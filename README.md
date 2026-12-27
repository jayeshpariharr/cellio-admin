# Cellio Admin (`cellio-admin`)

Internal founder and authorized-staff operations console strictly separated from consumer and merchant interfaces.

## Capabilities
- Founder Admin Sign-In against `cellio-backend` (`POST /api/v1/auth/login` — non-admins receive `403`).
- Merchant **KYB Verification Queue** (Verify / Reject / Suspend).
- **Listing Moderation Queue** (Approve / Pause / Reject public B2C listings).
- **City & Locality Coverage Config** (Vapi, Gunjan, Chala, GIDC, Daman, Silvassa, Valsad).
- **Disputes & Fraud Review Queue** (Investigate / Resolve).
- **Commercial Fee Config & Feature Flags** (live toggle sync).
- **Immutable Audit Log Viewer** (append-only actor, role, tenant, action, timestamp).

## Run Locally
```bash
# 1. Start authoritative backend
node ../cellio-backend/src/server.js

# 2. Serve Admin Console
python3 -m http.server 8790 --directory .
# Open http://localhost:8790/ (Sign in: admin@cellio.demo / CellioDemo!2026)
```

> **Security Note:** Never deploy publicly without SSO/MFA, IP allowlisting, HTTPS, and server-side RBAC.
