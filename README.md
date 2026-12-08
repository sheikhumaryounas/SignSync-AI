<img src="assets/logo_cropped.png" alt="SignSync AI" width="260" />

# SignSync AI

SignSync AI helps Deaf and hearing people talk to each other in Pakistan. One person signs to the
phone's camera and the app turns the sign into Urdu or English text (and speech, if they want). The
other person can type or speak, and the app shows the signs. The app runs in both English and Urdu.

It's a React Native app built with Expo. Sign recognition runs on a small Python server using a model
we trained on 20 ASL signs.

## Where it stands

Sign → Text is the part that works for real: you record a sign, the server runs our model on it, and
the answer comes back to the phone. The model knows 20 signs (bye, callonphone, drink, fine,
happy, hello, home, hungry, no, please, sad, see, sick, sleep, thankyou, time, wait, water, where,
yes) and gets 85.3% right on signers it never saw during training.

Some things are still placeholders:

- Accounts and conversation history can be stored in Supabase (see
  [Accounts and history](#accounts-and-history-supabase)). Without Supabase keys they use a mock
  backend that keeps everything on the phone.
- Settings and the admin screens still use the mock backend. The screens call the same API the real
  backend will have (`src/services/api`), so switching over shouldn't need screen changes.
- Speech → Sign doesn't do speech recognition yet. It fills in sample phrases.
- Text → Sign only knows the signs in our vocabulary.

## Running it

You need Node.js (20 or newer), Python 3.10–3.12 (mediapipe 0.10.18 doesn't support newer versions)
and the Expo Go app on your phone. Recording needs a real phone; it doesn't work in the browser.

Install the app:

```bash
git clone https://github.com/sheikhumaryounas/SignSync-AI.git
cd SignSync-AI
npm install
```

Set up the recognition server once (Windows; on macOS/Linux use `python3.12` and `.venv/bin/python`):

```powershell
cd server
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
cd ..
```

Then start everything:

```bash
npx expo start
```

and scan the QR code with Expo Go. Keep the phone and the laptop on the same Wi-Fi.

You don't have to start the Python server yourself. `metro.config.js` starts it with Expo, restarts it
if it crashes, and forwards the phone's requests to it, so you don't need IP addresses or firewall
rules. Loading the model takes 10–15 seconds after Expo starts. If the server won't come up, check
`.expo/sign-server.log`.

Without Supabase (no `.env`), you can log in quickly with the demo buttons on the login screen
(Deaf, Blind, Hearing, Admin). The password is `password123`. These demo accounts exist only in the
mock backend, not in Supabase.

## Accounts and history (Supabase)

Accounts, sign-in history and conversation history are stored in [Supabase](https://supabase.com)
when the app finds its keys in a `.env` file. Without that file the app runs as before on the
on-device mock, so you can skip this section if you only work on recognition or the UI.

### Joining the team's Supabase project

Ask whoever owns the team's Supabase project for its **Project URL** and **anon (publishable) key**.
Get them in a private message, never through GitHub. Then create a file named `.env` in the project
folder, next to `package.json`, with these two lines, and paste in the two values:

```
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-or-publishable-key
```

Restart Expo with a cleared cache, otherwise it keeps the old values:

```bash
npx expo start -c
```

Then create your own account in the app with **Create account**.

`.env` is in `.gitignore`. Never commit it, and never put the `service_role` / secret key in it: that
key bypasses every access rule in the database.

### Setting up a new Supabase project

Only one person does this, once per project. Everyone else follows the section above.

1. Create a project at [supabase.com](https://supabase.com/dashboard).
2. In **SQL Editor**, open a new query, paste all of [supabase/schema.sql](supabase/schema.sql) and
   click **Run**. It creates the tables, the access rules and the sign-up trigger. It is safe to run
   again after the file changes.
3. In **Authentication → Sign In / Providers → Email**, turn **Confirm email** off while testing.
   With it on, new accounts can't sign in until they open the link in the confirmation email. Turn
   it back on before a real release.
4. Copy the **Project URL** and the **anon / publishable key** from **Project Settings → API** and
   share them with the team privately.

The tables are `profiles`, `account_events` (sign-up, sign-in and profile changes),
`communication_sessions`, `translation_records` and the three `connect_` tables for two-phone rooms. Row
level security limits each user to their own rows and rooms.

To make an admin account, create a normal account in the app, then run this in the SQL Editor:

```sql
update profiles set role = 'admin' where email = 'their-email@example.com';
```

Nobody can make themselves admin from the app.

### Common problems

- **"Something went wrong" right after Create account**, or **"An account with this phone number
  already exists"** for a new number: the account was probably created in Supabase but the app
  couldn't read it. Make sure the whole `schema.sql` was run, including the `grant` lines at the
  end. Then sign in with that email instead of registering again, or delete the user under
  **Authentication → Users** and register again.
- **"Confirm your email first"**: **Confirm email** is still on (step 3 above).
- **The app still uses the demo accounts**: `.env` is missing, is not in the project root next to
  `package.json`, or Expo wasn't restarted with `-c`.

## SignSync Connect (two-phone conversation)

With SignSync Connect each person can talk from their own phone: one starts a room and gets a six-digit code, the other
joins with that code (Conversation tab → SignSync Connect, next to Messages / Sign guide).

With `.env` set, rooms run on Supabase, so two phones can talk over the internet. Run
[supabase/schema.sql](supabase/schema.sql) again after pulling this; until then, starting a room says
the database is not fully set up. Test with two phones signed in to two different accounts.

Pressing Back offers **Leave for now**, which keeps the room open; it is then listed on the SignSync
Connect screen to continue. **End** closes it for both. A phone that was away at that moment saves it to
History the next time it opens SignSync Connect.

- Only the room's two people can read it. Administrators can't.
- Messages stay in `connect_messages`. A deleted message keeps its row with the words removed.

While a room waits for its second person it shows a **QR code** (for someone standing next to you;
**Scan QR code** under Join a room, phones only) and **invites** by email or from people you have talked
with. An invite appears inside the other person's app, when it is open or the next time they open it.
No email or push notification is sent.

Without `.env`, rooms use a mock that only connects two tabs of the same browser (`npm run web`).

## Code layout

- `src/screens` holds the screens: `auth`, `user` (home, history, settings, profile), `preview` (Sign →
  Text, Text → Sign, Speech → Sign, Conversation) and `admin`.
- `src/components/ui` is our shared UI kit.
- `src/services/api` is the data layer: mock adapters in `mock/`, Supabase adapters in `supabase/`.
- `src/services/supabase/client.ts` creates the Supabase client from `.env`.
- `supabase/schema.sql` is the database schema to run in the Supabase SQL Editor.
- `src/services/recognition` talks to the recognition server.
- `src/i18n` has the English and Urdu strings.
- `server/` is the FastAPI server (`main.py`, `recognizer.py`).
- `server/pipeline/` has the training code and the trained model.

How the model was trained and where it struggles is written up in
[server/pipeline/asl20_conformer_face/RESULTS.md](server/pipeline/asl20_conformer_face/RESULTS.md).
Server options, such as how strictly it rejects unsure answers or how to use a server on another
computer, are in [server/README.md](server/README.md).

## Team

Umar Younas, Saad Zeeshan and Burhan Raza.

### Keeping your copy in step with `main`

Usually `git pull` is all you need. After pulling changes to `package.json`, run `npm install`; after
changes to `server/requirements.txt`, run
`server\.venv\Scripts\python -m pip install -r server\requirements.txt`.

**`main` was rewritten once, on 6 December 2026.** Commit `73ccc279` ("Show only the signed words
instead of a built sentence") was replaced by three commits with the same code (`6f1233e2`,
`61efaa21`, `c20744b1`). If you pulled between those two pushes, a plain `git pull` will fail or
create a tangled merge. Check with:

```bash
git branch --contains 73ccc279
```

If that lists `main`, your `main` has the old commit. Save or commit any work of your own first
(`git stash` keeps uncommitted changes), then move your `main` to the new history:

```bash
git fetch origin
git reset --hard origin/main
```

`git reset --hard` deletes uncommitted changes, which is why you stash them first; `git stash pop`
brings them back afterwards. If you have your own commits on top of the old `main`, don't reset:
rebase them with `git rebase --onto origin/main 73ccc279`.

If it lists nothing, or says it can't find `73ccc279`, your `main` never had the old commit and
`git pull` is enough.

## License

MIT, see [LICENSE](LICENSE).
