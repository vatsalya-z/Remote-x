# RemoteX — Environment Configuration Reference

All `.env*` files containing real credentials are excluded via [`.gitignore`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/.gitignore). Only `.env.example` templates with placeholder values are tracked.

## 1. Backend (`apps/api/.env`)
Template: [apps/api/.env.example](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/.env.example)  
Validated at startup by [env.validation.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/config/env.validation.ts):

| Variable | Required | Validation Rule |
| :--- | :--- | :--- |
| `NODE_ENV` | Optional (default `development`) | One of `development`, `test`, `staging`, `production` |
| `APP_VERSION` | Optional (default `0.1.0`) | Non-empty string |
| `PORT` | Optional (default `4000`) | Integer `1..65535` |
| `SUPABASE_URL` | **Yes** | Valid `https://` URL |
| `SUPABASE_PUBLISHABLE_KEY` | **Yes** | Non-empty; must not begin with `sb_secret_` |
| `SUPABASE_SECRET_KEY` | **Yes** | Non-empty; must not begin with `sb_publishable_` |

## 2. Dashboard (`apps/dashboard/.env.local`)
Template: [apps/dashboard/.env.example](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/dashboard/.env.example)

| Variable | Required | Rule |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | **Yes** | Public Supabase URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | **Yes** | Publishable key only (`sb_secret_*` rejected at runtime) |

## 3. Desktop (`apps/desktop/.env`)
Template: [apps/desktop/.env.example](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/desktop/.env.example)

| Variable | Required | Rule |
| :--- | :--- | :--- |
| `VITE_API_BASE_URL` | Optional (default `http://localhost:4000/api/v1`) | Non-secret backend API base URL only |
