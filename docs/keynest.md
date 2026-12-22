# KeyNest

Cleaners are given their KeyNest collection code for a clean automatically.

## Setting it up

1. KeyNest switch API access on for the account (ask their support), then make an
   API key under your profile on secure.keynest.com.
2. In Evo Stays, Settings, KeyNest: paste the key and press Connect. It is checked
   with KeyNest, then kept encrypted. It cannot be read back.
3. Edit each property, tick KeyNest under Access, and choose its key.

## What happens

- On the scheduler's ten minute pass, a clean with a cleaner and a KeyNest-linked
  property gets a collection code booked in that cleaner's name, valid for the day
  of the clean. It is booked on the day, or from 17:00 the day before.
- The cleaner is alerted and sees the code, the store and its opening hours on the
  clean. The alert does not contain the code.
- A code is replaced if the clean moves day or changes cleaner, and cancelled with
  KeyNest if the clean is cancelled.
- If the key is not in a store, or KeyNest refuses, the reason shows on the clean
  for the office, it is tried again every 30 minutes, and the office is alerted
  once the clean is within two hours.
- The office can book a code at once with "Get a code now" on the clean.

KeyNest allows 25 requests a minute per key, so calls are spaced 2.5 seconds apart.
Lockers (as opposed to stores) are not supported yet.

## Testing without a real account

`KEYNEST_BASE_URL` points the app at another server, and `KEYNEST_MIN_GAP_MS=0`
turns off the spacing. Neither is needed in production.
