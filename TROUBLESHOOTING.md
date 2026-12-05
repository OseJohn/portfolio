# Troubleshooting

## "Can't connect to the database": the 1-minute fix

Open a terminal **in the project folder** (the one containing `Cargo.toml`) and run:

```bash
./scripts/setup-db.sh
```

Type your computer password when asked. The script:

1. starts PostgreSQL if it isn't running,
2. creates the database user, or **resets its password to the one in `.env`**,
3. creates the database if it's missing,
4. tests the connection exactly the way the app connects.

It never deletes data, and you can run it as often as you like. When it prints
`✔ Connected`, press **Run** in VS Code again (or type `cargo run`).

---

## Read the message first

When the server can't start, the **last lines in the terminal** say what's wrong
and how to fix it. In VS Code the output is in the *Terminal* panel at the bottom.

| The message says… | What it means | Fix |
|---|---|---|
| `password authentication failed for user "portfolio"` | The password in `.env` doesn't match the one stored in PostgreSQL, or the user doesn't exist | `./scripts/setup-db.sh` |
| `database "portfolio" does not exist` | The database was never created (or was deleted) | `./scripts/setup-db.sh` |
| `PostgreSQL didn't answer` / `pool timed out` | PostgreSQL is stopped, or it's running on a different port | `sudo systemctl start postgresql` |
| `DATABASE_URL in .env isn't valid` | Typo in the URL | Use the format `postgres://USER:PASSWORD@localhost:5432/DATABASE` |
| `missing required environment variable DATABASE_URL` | `.env` wasn't found: the server was started from the wrong folder | Run it from the project folder. No `.env` yet? `cp .env.example .env` |
| `could not parse .env` | A value with spaces isn't in quotes | Write it as `OWNER_NAME="John Akhere"` |
| `Address already in use` | The server is already running (another terminal or VS Code tab) | Stop the other one with **Ctrl+C**, or change `PORT=` in `.env` |

---

## Why "password authentication failed" happens

There are **two copies** of the database password:

- one in **`.env`**, which the app sends when it connects, and
- one **inside PostgreSQL**, which PostgreSQL checks against.

They must match. If someone changes the copy inside PostgreSQL (for example
with `ALTER USER … PASSWORD`, `\password` in psql, a "change password" button in
pgAdmin/DBeaver, or by following another tutorial) and leaves `.env` alone, the
app gets locked out. That's what happened here: `.env` hadn't changed since
Oct 13, but the password inside PostgreSQL had.

**Rule:** to change the database password, edit `DATABASE_URL` in `.env` first,
then run `./scripts/setup-db.sh`. It copies the new password into PostgreSQL,
so both sides always change together.

---

## Step by step (if the quick fix didn't work)

**1. Is PostgreSQL running?**

```bash
pg_lsclusters
```

`Status` should be `online`. If it says `down`:

```bash
sudo systemctl start postgresql
```

If it won't start, the reason is in its log:

```bash
sudo tail -n 30 /var/log/postgresql/postgresql-18-main.log
```

To make PostgreSQL start automatically with the computer (already set up on this machine):

```bash
sudo systemctl enable postgresql
```

**2. Is it on the port your `.env` uses?** `pg_lsclusters` shows the port (normally
`5432`). It must match the `:5432` in `DATABASE_URL`.

**3. Test the login yourself.** Use the same URL as `DATABASE_URL` in `.env`:

```bash
psql "postgres://portfolio:portfolio@localhost:5432/portfolio" -c "select 1"
```

A table with `1` means the login works. If it fails, the error is the same one
the app gets.

**4. Repair it by hand** (this is what the script does). Put your `.env` password between the quotes:

```bash
sudo -u postgres psql -c "ALTER USER portfolio WITH PASSWORD 'portfolio';"
```

If that says the role doesn't exist, create the user and database:

```bash
sudo -u postgres psql -c "CREATE USER portfolio WITH PASSWORD 'portfolio';" -c "CREATE DATABASE portfolio OWNER portfolio;"
```

**5. Using a Mac with Homebrew PostgreSQL?** There's no `postgres` system user, so
run the script as:

```bash
DB_ADMIN_CMD="psql" ./scripts/setup-db.sh
```

---

## VS Code "Run" button

- Open the **portfolio** folder itself in VS Code (*File → Open Folder…*), not the Desktop.
  The Run button above `fn main` then starts the server from the right folder, so `.env` is found.
- The output appears in the *Terminal* panel. If it stops with `fatal:`, read the lines under it.
- Press **Ctrl+C** in that terminal to stop the server before pressing Run again.

---

## Other common problems

**Contact-form emails don't arrive.** The startup log should say `SMTP connection verified`.
If it doesn't, the line after `error=` gives Gmail's reason. The usual cause is the
`SMTP_PASSWORD` App Password, which must be exactly 16 letters (create a new one at
https://myaccount.google.com/apppasswords). Messages are always saved in the database
first and are emailed automatically once email works again.

**My changes to the site don't show up.** Reload with **Ctrl+Shift+R**. If you added a
new icon or a new Tailwind class, rebuild first: `cd frontend && npm run build`.

**Check everything at once** while the server is running:

```bash
curl http://localhost:8080/api/health
```

`"database":"up"` and `"email":"configured"` mean both are working.
