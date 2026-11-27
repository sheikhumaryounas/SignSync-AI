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

- Accounts, history, settings sync and the admin screens use a mock backend that keeps everything on
  the phone. The screens call the same API the real backend will have (`src/services/api`), so
  switching over shouldn't need screen changes.
- Speech → Sign doesn't do speech recognition yet. It fills in sample phrases.
- Text → Sign only knows the signs in our vocabulary.

## Running it

You need Node.js (20 or newer), Python 3.10–3.12 (mediapipe 0.10.14 doesn't support newer versions)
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

To log in quickly, use the demo buttons on the login screen (Deaf, Blind, Hearing, Admin). The
password is `password123`.

## Code layout

- `src/screens` holds the screens: `auth`, `user` (home, history, settings, profile), `preview` (Sign →
  Text, Text → Sign, Speech → Sign, Conversation) and `admin`.
- `src/components/ui` is our shared UI kit.
- `src/services/api` is the data layer with its mock adapters.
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

## License

MIT, see [LICENSE](LICENSE).
