"""Dev tool (not shipped): extracts every Arabic UI/server string and builds English dictionaries via the LLM.

Run: python /app/scripts/i18n_build.py extract   -> /app/scripts/i18n_src.json
     python /app/scripts/i18n_build.py translate -> /app/scripts/i18n_en_cache.json (incremental)
     python /app/scripts/i18n_build.py emit      -> mobile/src/i18n_en.json + backend/i18n_en.json
Templates use {0},{1}… for interpolated parts.
"""
import asyncio
import glob
import json
import os
import re
import sys

ROOT = "/app"
AR = re.compile(r"[\u0600-\u06FF]")
SRC = f"{ROOT}/scripts/i18n_src.json"
CACHE = f"{ROOT}/scripts/i18n_en_cache.json"


def balanced(s, i, open_="{", close="}"):
    depth = 0
    while i < len(s):
        if s[i] == open_:
            depth += 1
        elif s[i] == close:
            depth -= 1
            if depth == 0:
                return i
        i += 1
    return -1


def tpl_from_js_template(body):
    out, n, i = "", 0, 0
    while i < len(body):
        if body.startswith("${", i):
            j = balanced(body, i + 1)
            if j < 0:
                return None
            out += "{%d}" % n
            n += 1
            i = j + 1
        else:
            out += body[i]
            i += 1
    return out


def norm(t):
    t = t.replace("\\n", "\n").strip()
    return t if AR.search(t) else None


def extract_js(text):
    found = set()
    # template literals
    for m in re.finditer(r"`((?:[^`\\]|\\.)*)`", text, re.S):
        if AR.search(m.group(1)):
            t = tpl_from_js_template(m.group(1))
            if t:
                # pieces too: a template is often split at runtime by other ${}
                found.add(t.strip())
    for m in re.finditer(r'"((?:[^"\\\n]|\\.)*)"|\'((?:[^\'\\\n]|\\.)*)\'', text):
        v = m.group(1) if m.group(1) is not None else m.group(2)
        v = norm(v or "")
        if v:
            found.add(v)
    # JSX text nodes: >text< or >text{  or }text<
    for m in re.finditer(r"[>}]([^<>{}`\"]*[\u0600-\u06FF][^<>{}`\"]*)[<{]", text):
        v = norm(m.group(1))
        if v and "=>" not in v and ";" not in v:
            found.add(v)
    return found


def tpl_from_py_f(body):
    out, n, i = "", 0, 0
    while i < len(body):
        if body.startswith("{{", i):
            out += "{"; i += 2; continue
        if body[i] == "{":
            j = balanced(body, i)
            if j < 0:
                return None
            out += "{%d}" % n
            n += 1
            i = j + 1
        else:
            out += body[i]
            i += 1
    return out


def extract_py(text):
    found = set()
    for m in re.finditer(r'(f?)"((?:[^"\\\n]|\\.)*)"', text):
        v = m.group(2)
        if not AR.search(v):
            continue
        v = tpl_from_py_f(v) if m.group(1) else v
        if v and v.strip():
            found.add(v.strip())
    return found


def extract():
    mobile, backend = set(), set()
    for f in glob.glob(f"{ROOT}/mobile/app/**/*.tsx", recursive=True) + glob.glob(f"{ROOT}/mobile/src/**/*.ts*", recursive=True):
        if "i18n_en" in f or "/utils/" in f:
            continue
        mobile |= extract_js(open(f, encoding="utf-8").read())
    for f in glob.glob(f"{ROOT}/backend/*.py"):
        if f.endswith("seed_data.py"):  # demo content (people's names, titles) must not be translated; only places + games
            continue
        backend |= extract_py(open(f, encoding="utf-8").read())
    sys.path.insert(0, f"{ROOT}/backend")
    from seed_data import GAMES, REGIONS  # region / governorate / district names + game names
    places = {g["name"] for g in GAMES}
    for r in REGIONS:
        places.add(r["name"])
        for c in r.get("cities", r.get("governorates", [])):
            places.add(c["name"])
            for d in c.get("districts", []) or []:
                places.add(d if isinstance(d, str) else d.get("name", ""))
    places.discard("")
    allx = sorted(mobile | backend | places)
    json.dump({"mobile": sorted(mobile | backend | places), "backend": sorted(backend | places), "all": allx}, open(SRC, "w"), ensure_ascii=False, indent=0)
    print("mobile", len(mobile), "backend", len(backend), "places", len(places), "all", len(allx))


SYSTEM = """You translate the UI and server texts of «لعبتنا» (Leabatna), a Saudi sports & games activities app (players organize
football/padel/baloot/hiking… activities, book venues, store, academies, owner admin), from Arabic to natural, concise English.
Rules: keep placeholders like {0} {1} exactly (same count, you may reorder); keep emojis, punctuation like • — and numbers;
short labels stay short (Title Case for buttons/headers is fine); Saudi place names use standard English names (الرياض→Riyadh,
جدة→Jeddah, المنطقة الشرقية→Eastern Province, حي العليا→Al Olaya); currency ريال/ر.س→SAR; «لعبتنا»→Leabatna;
«رسوم الجدية»→confirmation fee; «مستحقاتي»→My dues. If a string is already partly English, translate the Arabic parts.
Reply ONLY with a JSON object mapping each given id to its English text."""


async def translate():
    from dotenv import load_dotenv
    from emergentintegrations.llm.chat import LlmChat, UserMessage
    load_dotenv(f"{ROOT}/backend/.env")
    src = json.load(open(SRC))["all"]
    cache = json.load(open(CACHE)) if os.path.exists(CACHE) else {}
    todo = [s for s in src if s not in cache]
    print("todo", len(todo))
    batches = [todo[i:i + 120] for i in range(0, len(todo), 120)]
    sem = asyncio.Semaphore(6)

    async def run(bi, batch):
        async with sem:
            for attempt in range(3):
                try:
                    chat = LlmChat(api_key=os.environ["EMERGENT_LLM_KEY"], session_id=f"i18n-{bi}-{attempt}", system_message=SYSTEM).with_model("openai", "gpt-4o")
                    payload = {str(i): s for i, s in enumerate(batch)}
                    out = await chat.send_message(UserMessage(text=json.dumps(payload, ensure_ascii=False)))
                    out = out.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
                    res = json.loads(out)
                    for i, s in enumerate(batch):
                        en = res.get(str(i))
                        if isinstance(en, str) and en.strip() and sorted(re.findall(r"\{\d+\}", en)) == sorted(re.findall(r"\{\d+\}", s)):
                            cache[s] = en.strip()
                    print("batch", bi, "ok")
                    return
                except Exception as e:  # noqa: BLE001
                    print("batch", bi, "retry", attempt, str(e)[:120])

    await asyncio.gather(*[run(i, b) for i, b in enumerate(batches)])
    json.dump(cache, open(CACHE, "w"), ensure_ascii=False, indent=0)
    print("cached", len(cache), "missing", len([s for s in src if s not in cache]))


def emit():
    src = json.load(open(SRC))
    cache = json.load(open(CACHE))
    for key, path in (("mobile", f"{ROOT}/mobile/src/i18n_en.json"), ("backend", f"{ROOT}/backend/i18n_en.json")):
        exact, tpls = {}, {}
        for s in src[key]:
            if s in cache:
                for k, v in ((s, cache[s]), (s.strip("—•-:،. ()"), cache[s].strip("—•-:,. ()"))):  # also a bare variant
                    if k and re.search(r"[\u0600-\u06FF]", k):
                        (tpls if re.search(r"\{\d+\}", k) else exact).setdefault(k, v)
        json.dump({"exact": exact, "templates": tpls}, open(path, "w"), ensure_ascii=False, separators=(",", ":"))
        print(path, len(exact), len(tpls))


if __name__ == "__main__":
    {"extract": extract, "translate": lambda: asyncio.run(translate()), "emit": emit}[sys.argv[1]]()
