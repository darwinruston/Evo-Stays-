# KeyNest

Cleaners are given their KeyNest collection code for a clean automatically.

## Setting it up

1. KeyNest switch API access on for the account (ask their support), then make an
   API key under your profile on secure.keynest.com.
2. In Evo Stays, Settings, KeyNest: paste the key and press Connect. It is checked
   with KeyNest, then kept encrypted. It cannot be read back.
3. Edit each property, tick KeyNest under Access, and choose its key.

## What happens

- A clean with a cleaner and a KeyNest-linked property gets a collection code booked
  in that cleaner's name, valid for the day of the clean, from 17:00 the day before.
- KeyNest only gives a code once the guest has put the key back in a store. Until
  then the cleaner sees "The key has not been put back in KeyNest yet" and the
  office is not alarmed. Evo Stays checks again on every ten minute pass, and the
  moment the key is back the code is booked and the cleaner is alerted.
- For an instant release, paste the address shown under Settings, KeyNest, Instant
  codes into your KeyNest profile as the webhook URL. KeyNest then says the moment
  a key is dropped off. The address has a secret in it: keep it private. The site
  has to be reachable from the internet for KeyNest to call it.
- The cleaner is alerted and sees the code, the store and its opening hours on the
  clean. The alert does not contain the code.
- A code is replaced if the clean moves day or changes cleaner, and cancelled with
  KeyNest if the clean is cancelled.
- If KeyNest refuses for another reason, it shows on the clean for the office, is
  tried again every 30 minutes, and the office is alerted once the clean is within
  two hours. A key still out when the clean is that close also alerts the office.
- The office can book a code at once with "Get a code now" on the clean.

KeyNest allows 25 requests a minute per key, so calls are spaced 2.5 seconds apart.
Lockers (as opposed to stores) are not supported yet.

## Testing without a real account

`KEYNEST_BASE_URL` points the app at another server, and `KEYNEST_MIN_GAP_MS=0`
turns off the spacing. Neither is needed in production.
