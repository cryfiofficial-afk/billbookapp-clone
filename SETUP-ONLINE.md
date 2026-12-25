# Put Galla online for your phone and computer

You do this once. It takes a free Supabase account (the database) and a free Netlify account (the web address).

## 1. Create the database
1. Sign up at https://supabase.com and create a new project. Choose the **Mumbai** region. Save the database password somewhere safe.
2. Open **SQL Editor**, paste everything from `database/setup.sql`, and click **Run**.
3. Open **Authentication > Users > Add user > Create new user**. Enter your email and a strong password, with **Auto Confirm User** on. This is your Galla sign-in.
4. In the **Authentication** sign-in settings, turn off **Allow new users to sign up**.

## 2. Connect the app
1. In Supabase, copy the **Project URL** and the **publishable key** (or the `anon` key). Never use the secret or `service_role` key.
2. Put them between the quotes in `src/config.ts`.
3. Run `npm run build`.

## 3. Get a web address
1. Sign up at https://netlify.com and drag the `dist` folder onto the page for adding a site by hand.
2. You get an address such as `https://something.netlify.app`. Use this address on every device from now on.

## 4. Sign in, computer first
1. If you already have bills in Galla on the computer, open the old address, go to **Settings > Phone and computer** and sign in there first. This uploads them.
2. Open the new address on the computer and sign in.
3. Open it on the phone in Chrome, sign in, then choose **Add to Home screen** from the menu.

## Good to know
- Each device or browser you sign in on has its own bill series: the first uses 001, the next B001, then C001. Clearing browser data makes it a new device.
- If two people edit the same bill at the same time, the first one to sync is kept and the other person is told.
- Check Supabase's current free plan limits. Free projects can be paused when unused, and may have no automatic backups, so keep pressing **Save a copy now** in Settings every week.
