# Cobalt accounts

Guest conversion, local imports and PDF export work without an account. Guests see a sample explorer. Signed-in users can explicitly save a generated PDF in private Supabase Storage. See [Cloud PDFs](cloud-pdfs.md).

## Configure the project

1. Open the Supabase project’s Connect dialog. Copy the project URL and publishable key to `.env.local` at the project root. Keep the existing import variables unchanged.

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
   ```

   Both variables are public in the browser bundle. Never paste a secret key, service-role key, database credentials or Google client secret here. Use the default Supabase project domain.

2. Under Authentication → URL Configuration, set Site URL to the deployed site origin. Add exact redirect URLs for each environment you use.

   - `http://localhost:3000/auth/callback`
   - `https://gpttopdf.vercel.app/auth/callback` if using the original production domain
   - The exact HTTPS callback for the branch deployment when testing a preview

3. Enable the Email provider, email confirmations and signups. Set the password minimum to at least eight characters. Use the default confirmation and recovery templates with the Supabase confirmation URL. The built-in mail service limits recipients to project team members. Configure custom SMTP before inviting other users.
4. For Google, configure a Web application OAuth client in Google Cloud. Use the Supabase Google provider’s callback URL as the authorized redirect URI, typically `https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback`. Configure the site origins and consent screen, and add test users if applicable. Enable Google in Supabase and save the client ID and secret there.
5. Add the same two public variables to the intended Vercel environment. Restart local development with `npm run dev` or rebuild with `npm run build` followed by `npm run start`. Vercel needs a fresh deployment after variable changes.

## Verify

- Open the homepage. Choose **Log in** → **Create account**. Use your own test address. Open the latest verification link in the same browser profile and on the same site origin where you signed up. PKCE needs the browser’s original verifier. Check **Account**, reload, then log out.
- Sign in with email and password. While signed out, request a reset and open the email in that browser. Confirm mismatched passwords are rejected. Update the password, log out, and verify the new password.
- Import a document, then choose **Continue with Google**. Allow the new tab, complete consent and return to the original tab. Confirm the document remains available and the Account button appears.
- On a guest build with both variables unset, verify that Log in explains the configuration status and that export still works.

## Automated tests

CI builds against an intercepted fixture URL and synthetic publishable key. To reproduce the authentication tests locally in a temporary PowerShell session, use these values only for that test build.

```powershell
$env:NEXT_PUBLIC_SUPABASE_URL = "https://cobalt-test.supabase.co"
$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_fixture"
npm run check
npx playwright test tests/browser/auth.spec.mjs
```

Close that terminal and rebuild with the real project configuration before using live sign-in. Browser tests simulate provider responses. They do not verify live SMTP, OAuth consent or dashboard configuration.

## Session boundary

The browser SDK persists and refreshes the session. Logging out clears the local session for the current browser profile. Account state controls presentation only. Cloud saves verify the access token on the server. Storage policies enforce account ownership on uploads, downloads, listing and deletion.

[Supabase PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow) · [Email](https://supabase.com/docs/guides/auth/passwords) · [Google](https://supabase.com/docs/guides/auth/social-login/auth-google) · [SMTP](https://supabase.com/docs/guides/auth/auth-smtp)
