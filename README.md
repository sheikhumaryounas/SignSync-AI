<img src="assets/logo_cropped.png" alt="SignSync AI" width="260" />

# SignSync AI

SignSync AI helps Deaf and hearing people talk to each other in Pakistan. One person signs to the
phone's camera and the app turns the sign into Urdu or English text (and speech, if they want). The
other person can type or speak, and the app shows the signs. They can share one phone, or each use
their own with [SignSync Connect](#signsync-connect-two-phone-conversation). The app runs in both
English and Urdu.

It's a React Native app built with Expo. Sign recognition runs on a small Python server using a model
we trained on 20 ASL signs.

## Where it stands

Sign → Text is the part that works for real: you record a sign, the server runs our model on it, and
the answer comes back to the phone. The model knows 20 signs (bye, callonphone, drink, fine,
happy, hello, home, hungry, no, please, sad, see, sick, sleep, thankyou, time, wait, water, where,
yes) and gets 85.3% right on signers it never saw during training.

Some things are still placeholders:

- Accounts, conversation history and two-phone rooms can be stored in Supabase (see
  [Accounts and history](#accounts-and-history-supabase)). Without Supabase keys they use a mock
  backend that keeps everything on the phone.
- Preferences and the admin's model metrics still use the mock backend. The screens call the same API the real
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

Accounts, sign-in history, conversation history and SignSync Connect rooms are stored in
[Supabase](https://supabase.com) when the app finds its keys in a `.env` file. Without that file the app runs as before on the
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

| Tables | What they hold |
|---|---|
| `profiles`, `account_events` | Accounts, and their sign-up, sign-in, sign-out and profile changes |
| `sign_events` | When a user signed, never which sign |
| `communication_sessions`, `translation_records` | Each user's conversation history |
| `connect_rooms`, `connect_members`, `connect_messages`, `connect_invites` | Two-phone rooms and invites |
| `gesture_vocabulary`, `dataset_samples` | The admin's sign list and reference clip details (the videos stay on the device) |
| `system_settings`, `audit_log` | The confidence threshold, and the admin activity log |

Row level security limits each user to their own rows and rooms. Everyone reads the sign list and the
threshold, so an admin's change applies on every phone; only administrators change them. Administrators
can also see accounts and their activity, but not conversations.

**When `schema.sql` changes**, the owner of the project runs the whole file again. Teammates who share
that project don't need to.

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
- **"The database is not fully set up"**: `schema.sql` has changed since it was last run. Run all of it
  again.
- **"Confirm your email first"**: **Confirm email** is still on (step 3 above).
- **The app still uses the demo accounts**: `.env` is missing, is not in the project root next to
  `package.json`, or Expo wasn't restarted with `-c`.

## SignSync Connect (two-phone conversation)

Each person talks from their own phone, over the internet. Open it from the **Conversation** tab →
**SignSync Connect**, and choose whether you will **Sign** or **Speak or type**. It needs the Supabase
setup above.

### Getting two people into a room

One person taps **Start a room**. A room holds two people, and the other one can join in any of these
ways:

| Where they are | What to do |
|---|---|
| Next to you | They tap **Scan QR code** and point the camera at your screen (phones only) |
| Far away | You send an invite to the email they sign in with, or to someone you have talked with |
| Either | They type your six-digit code under **Join a room** |

An invite appears **inside the other person's app**, with Join, Later and Decline. They see it straight
away if the app is open, otherwise the next time they open it. No email or push notification is sent.
The app answers the same way for an email with no account, so it doesn't reveal who is registered.

### In the conversation

- A signer can use **Sign with camera** or type. The other phone shows the message and can speak it.
- Speech follows the listener's **Output language** setting: English, Urdu, or both (English first).
  Typed text is spoken as typed; it isn't translated sentence by sentence.
- A speaker can type. The microphone fills in a sample sentence, as there is no speech recognition yet.
- Touch and hold your own message to delete it from both phones.

### Leaving and ending

Pressing Back offers **Leave for now**, which keeps the room open; it is then listed on the SignSync
Connect screen to continue. **End** closes it for both and saves it to each person's History. A phone
that was away at that moment saves it the next time it opens SignSync Connect.

Only the room's two people can read it; administrators can't. Messages stay in `connect_messages` after
a room ends, and a deleted message keeps its row with the words removed.

### Testing it

Use two phones signed in to two different accounts. On one laptop, use a normal and a private window of
the browser: two ordinary tabs share one sign-in. Without `.env`, rooms use a mock that only connects
tabs of the same browser.

## Code layout

- `src/screens` holds the screens: `auth`, `user` (home, history, settings, profile), `preview` (Sign →
  Text, Text → Sign, Speech → Sign, Conversation) and `admin`.
- `src/components/ui` is our shared UI kit.
- `src/services/api` is the data layer: mock adapters in `mock/`, Supabase adapters in `supabase/`.
- `src/services/supabase/client.ts` creates the Supabase client from `.env`.
- `src/services/rooms` keeps track of SignSync Connect invites and rooms not yet saved to history. Its
  screens are `Room*Screen.tsx` in `src/screens/preview`.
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
