# Auth testing (Leabatna)
- Bearer JWT (POST /api/auth/login → {token,user}); /api/auth/me returns pledge_required + pledge_text.
- Register requires dob, gender, pledge_accepted=true; banned emails → 403.
- Status checks: banned → 403 at login and on any authenticated request; suspended until date → 403 with date.
- Credentials: /app/memory/test_credentials.md
