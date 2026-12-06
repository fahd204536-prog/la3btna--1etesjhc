"""Remote push notifications through Expo's push service (one API for Android/FCM and iOS/APNs).

Every in-app notification (server.notify) is also pushed to the user's devices, except match reminders:
the device schedules its own local reminder for those, which also works when the server is asleep.
"""
import asyncio
import logging
import os
from typing import Literal

import httpx
from fastapi import APIRouter
from pydantic import BaseModel, Field
from pymongo import ASCENDING, IndexModel

from server import INDEXES, CurrentUser, db, now_iso

router = APIRouter(prefix="/api")
log = logging.getLogger(__name__)

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"
SKIP_TYPES = {"reminder"}  # covered by the device's local reminder
INDEXES.update({"push_tokens": [IndexModel([("token", ASCENDING)], name="token", unique=True),
                                IndexModel([("user_id", ASCENDING)], name="user")]})
_tasks: set = set()  # keep references so fire-and-forget sends are not garbage-collected


class TokenIn(BaseModel):
    token: str = Field(pattern=r"^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$", max_length=200)
    platform: Literal["android", "ios"] = "android"


@router.post("/me/push-token")
async def save_token(body: TokenIn, user: CurrentUser):
    # a device belongs to whoever signed in on it last
    await db.push_tokens.update_one({"token": body.token}, {"$set": {"user_id": user.id, "platform": body.platform, "updated_at": now_iso()}},
                                    upsert=True)
    return {"ok": True}


@router.post("/me/push-token/remove")
async def remove_token(body: TokenIn, user: CurrentUser):
    await db.push_tokens.delete_one({"token": body.token, "user_id": user.id})
    return {"ok": True}


async def send_push(user_id: str, title: str, body: str, data: dict) -> int:
    tokens = [t["token"] async for t in db.push_tokens.find({"user_id": user_id}, {"token": 1})]
    if not tokens:
        return 0
    messages = [{"to": t, "title": title, "body": body, "data": data, "sound": "default", "channelId": "default"} for t in tokens]
    headers = {"Accept": "application/json", "Content-Type": "application/json"}
    if os.environ.get("EXPO_ACCESS_TOKEN"):  # optional: required only if "enhanced push security" is enabled on expo.dev
        headers["Authorization"] = f"Bearer {os.environ['EXPO_ACCESS_TOKEN']}"
    try:
        async with httpx.AsyncClient(timeout=15) as c:
            r = await c.post(EXPO_PUSH_URL, json=messages, headers=headers)
        r.raise_for_status()
        tickets = r.json().get("data", [])
    except Exception as exc:  # push is best-effort: the in-app notification is already saved
        log.warning("push send failed: %s", exc)
        return 0
    for token, ticket in zip(tokens, tickets):
        if ticket.get("status") == "error":
            err = (ticket.get("details") or {}).get("error")
            if err == "DeviceNotRegistered":  # app uninstalled or token rotated
                await db.push_tokens.delete_one({"token": token})
            else:
                log.warning("push ticket error %s: %s", err, ticket.get("message"))
    return len(tokens)


def push_later(user_id: str, type_: str, title: str, body: str, activity_id) -> None:
    if type_ in SKIP_TYPES:
        return
    task = asyncio.create_task(send_push(user_id, title, body, {"type": type_, "activity_id": activity_id}))
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
