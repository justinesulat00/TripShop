# TripShop

## Run locally

1. Install Node.js 24 or newer.
2. In PowerShell, copy the example with `Copy-Item .env.example .env`. Set
   `SESSION_SECRET` in `.env` to a private random value of at least 32
   characters, and set `SUPABASE_DB_URL` to your PostgreSQL connection URI.
   Keep `.env` out of source control.
3. Install dependencies with `npm install`.
4. To import the existing local SQLite data, run `npm run supabase:migrate`.
   Run this for the initial import; the application uses Supabase directly
   afterward.
5. If the database does not already contain an administrator, add
   `ADMIN_USERNAME`, `ADMIN_EMAIL`, and
   `ADMIN_PASSWORD` (at least 12 characters) to `.env`, then run:

   ```sh
   npm run admin:create
   ```

   Remove `ADMIN_PASSWORD` from `.env` after the account has been created.
   Administrator accounts cannot be created through public registration.
6. Start the server with `npm start` and open
   [http://localhost:3000](http://localhost:3000).

Public registration only creates client accounts. Clients can shop, keep a
cart, and submit orders. Admin pages and product-management, user-list, and
order-list endpoints require an authenticated admin session. Product prices
for orders are calculated by the server, not trusted from the browser.

## Docker

Copy `.env.example` to `.env`, set `SUPABASE_DB_URL`, and replace the
placeholder `SESSION_SECRET` with a private random value, then build and start
with:

```sh
docker compose up --build
```

Set `ADMIN_USERNAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in your shell, then
run `docker compose run --rm --env ADMIN_USERNAME --env ADMIN_EMAIL --env ADMIN_PASSWORD tripshop npm run admin:create`.

## Deploy to Render

1. Push the project to a GitHub repository and create a Render **Web Service**
   from that repository. Select the Docker runtime so Render uses the included
   `Dockerfile`.
2. Add these environment variables in Render's service settings:
   - `SUPABASE_DB_URL`: the PostgreSQL URI from Supabase's **Session pooler**
     connection settings.
   - `SESSION_SECRET`: a private random value of at least 32 characters.
   - `NODE_ENV`: `production`.
   - `APP_ORIGIN`: the exact HTTPS URL Render assigns to the service.
3. Deploy. Render supplies `PORT`; the server listens on it automatically.
   Keep database credentials and other secrets in Render's environment
   settings, not in source control.

## Roles

- **Client:** product browsing, cart checkout, and client account page.
- **Admin:** client and order listings, plus product create/edit/delete.

Users, sessions, products, and orders are stored in Supabase PostgreSQL.
Passwords are hashed with scrypt, and session cookies are HTTP-only and
same-site.
