# Postman API Run Guide — Google Ads & Leads CRM Portal

This folder includes a ready-to-import Postman Collection covering all **18 frontend API routes** (**24 HTTP operations**):

- **Collection File:** `postman/google-leads-portal.postman_collection.json`

---

## 1. Quick Import & Setup in Postman

1. Open **Postman** and click **Import** (top-left).
2. Select **`postman/google-leads-portal.postman_collection.json`**.
3. Click the imported collection **`Google Ads & Leads CRM Portal — Frontend APIs`** -> open the **Variables** tab and verify:
   - **`baseUrl`**: `https://google-leads-rxsi.vercel.app` *(pre-configured for live Vercel)*
   - **`username`**:
     - Super Admin: `ipopidental`
     - Or any clinic username: `mainstreet`, `caredental`, `parkrow`, `brightwhite`, `bryan`, `bliss`, `deluxekilgore`, `deluxenacogdoches`, `ipopiprepaid`, `sweetsmiles`, `primedental`, `brownfield02`, `compassiondental`, `brownfielddental`, `lamesadental`, `seminoledental`, `lamborghiniblr`, `ableautotransport`
   - **`password`**: Enter the password for that username, then click **Save** (`Ctrl+S`).

---

## 2. How Authentication Works in Postman (Bearer Token + Session Cookie)

Every login (`POST /api/auth/login`) returns a **Bearer auth token** (`token`) in the JSON response (valid for 7 days) **and** sets the `ads_analytics_session` `HttpOnly` cookie:

```json
{
  "success": true,
  "token": "<64-char-auth-token>",
  "tokenType": "Bearer",
  "expiresAt": "2026-12-19T05:35:00.000Z",
  "user": {
    "id": 1,
    "username": "ipopidental",
    "email": "ipopidental",
    "fullName": "Ipopi Platform Admin",
    "role": "super_admin",
    "dealerIds": []
  }
}
```

1. Run **`1. Authentication -> 1.2 Sign In (Run This First)`** (`POST {{baseUrl}}/api/auth/login`).
2. Postman's built-in Test script automatically saves `token` into `{{authToken}}` and attaches `Authorization: Bearer {{authToken}}` to every request in Folders **1–7** (you can also pass `Authorization: Bearer <token>` or `X-Auth-Token: <token>` from any mobile/web client).
3. If you switch `username` (for example, from `ipopidental` to `mainstreet`), simply click **Send** on **`1.2 Sign In`** again to update `{{authToken}}`.

---

## 3. Recommended Order to Run & Test All 18 Routes

The collection includes automatic Postman **Tests** scripts that capture IDs (`dealerId`, `accountId`, `campaignDbId`, `leadId`, `userId`) from list responses so detail/update endpoints work immediately without manual copy-paste.

### Folder 1 — Authentication (3 routes)
- **`POST /api/auth/login`** — Body:
  ```json
  {
    "username": "{{username}}",
    "password": "{{password}}"
  }
  ```
- **`GET /api/auth/session`** — Confirms `"authenticated": true`, `role`, and assigned `dealerIds`.
- **`POST /api/auth/logout`** — Ends the session *(run last when finished testing)*.

### Folder 2 — Shared Layout & Account Scope (2 routes)
- **`GET /api/dealers`** — Lists clinics/dealerships and auto-saves the first `id` into `{{dealerId}}`.
- **`POST /api/dealers`** *(Super Admin)* — Creates a new dealership tenant.
- **`GET /api/google-ads/accounts`** — Lists connected Google Ads accounts and auto-saves the first client account `id` into `{{accountId}}`.
- **`POST /api/google-ads/accounts`** *(Super Admin)* — Connects an account manually or updates its webhook secret.

### Folder 3 — Overview & Lead Qualification Reports (3 routes)
Supported `preset` values on all report endpoints:
`today`, `yesterday`, `this_week`, `this_month`, `last_month`, `last_30_days`, or `custom` (with `&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD`).

- **`GET /api/google-ads/reports/summary?preset=this_month`**
  - Returns Ads KPIs (`totalSpend`, `totalImpressions`, `totalClicks`, `activeCampaignConversions`, `totalLeads`, `qualifiedLeads`), `leadStatusOverview` (`newPatientsYes`, `oldPatientsNo`, `scheduledYes`, `notScheduledNo`, `pendingNotUpdated`), `qualificationPercentage`, and `lastSyncedAt`.
- **`GET /api/google-ads/reports/spending?preset=this_month`**
  - Returns `todaySpend`, `yesterdaySpend`, `currentMonthSpend`, `previousMonthSpend`, `selectedRangeSpend`, and `campaignSpending`.
- **`GET /api/google-ads/reports/daily?preset=this_month`**
  - Returns day-by-day metrics for Super Admin performance charts.

### Folder 4 — Campaigns (2 routes)
- **`GET /api/google-ads/campaigns?preset=this_month&status=ENABLED&sortBy=spend&sortOrder=desc&page=1&pageSize=20`**
  - Lists active running campaigns and auto-saves the first campaign database `id` into `{{campaignDbId}}`.
  - Add `&format=csv` to download a CSV export.
- **`GET /api/google-ads/campaigns/{{campaignDbId}}?preset=this_month`**
  - Returns single campaign metrics and daily spend series.

### Folder 5 — Leads CRM & Remarks (2 routes)
- **`GET /api/google-ads/leads?preset=this_month&page=1&pageSize=20`**
  - Lists leads with call duration, status, `isNewPatient`, `isScheduled`, `lastRemark`, and `remarkUpdatedAt`, and auto-saves `{{leadId}}`.
  - Add `&format=csv` to download leads as CSV.
- **`POST /api/google-ads/leads`**
  - Creates a website lead record in MySQL (with deduplication).
- **`GET /api/google-ads/leads/{{leadId}}`**
  - Loads full lead details + all stacked `remarks` (`Latest` on top of `Previous` updates).
- **`PATCH /api/google-ads/leads/{{leadId}}`** — Body:
  ```json
  {
    "leadStatus": "Appointment Booked",
    "isNewPatient": "Yes",
    "isScheduled": "Yes",
    "remark": "Confirmed new patient dental consultation for Friday 10:30 AM."
  }
  ```

### Folder 6 — Accounts & Google Ads Sync *(Super Admin)* (4 routes)
- **`POST /api/google-ads/sync`** — Body:
  ```json
  {
    "syncType": "incremental"
  }
  ```
  *(Optional fields: `"accountId": 2`, `"dealerId": 2`, `"syncType": "historical"`, `"startDate": "2026-11-01"`, `"endDate": "2026-12-11"`.)*
- **`GET /api/google-ads/sync/status?limit=25`** — Views recent sync run logs and scheduler intervals.
- **`GET /api/google-ads/auth?dealerId={{dealerId}}`** — Browser redirect endpoint to begin Google OAuth 2.0.
- **`POST /api/google-ads/disconnect`** — Body: `{ "accountId": 1, "revokeRemoteToken": false }`.

### Folder 7 — Dealership Access & User Logins *(Super Admin)* (2 routes)
- **`GET /api/users`** — Lists all Super Admin and Clinic username logins and auto-saves `{{userId}}`.
- **`POST /api/users`** — Creates a new clinic username login:
  ```json
  {
    "username": "weatherford_staff",
    "fullName": "Weatherford Front Desk",
    "password": "ClinicStaff@2026",
    "role": "dealer_admin",
    "dealerIds": [1]
  }
  ```
- **`PATCH /api/users/{{userId}}`** — Renames a username, resets a password, toggles `isActive`, or updates assigned `dealerIds`.
- **`DELETE /api/users/{{userId}}`** — Deletes a user login.
