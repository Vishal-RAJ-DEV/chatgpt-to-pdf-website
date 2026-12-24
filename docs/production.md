# Running Cobalt Studio on one host

Use a Docker host that permits user-initiated public share retrieval and Chromium. The website, importer and renderer share one origin. No separate import URL or Vercel deployment is required. Start with one replica. Do not expose the container directly to the internet.

## Prepare the private library

1. Back up the Supabase database. In the SQL editor run the private bucket migration once if needed. Then run [the library migration](../supabase/migrations/202612200001_pdf_library.sql). It adds account-scoped metadata and a storage admission policy. Existing PDF bytes and object names stay in place. Without this migration, original names remain available and organization controls are disabled.
2. Configure [Supabase Auth](authentication.md), including the exact HTTPS callback URL for your hostname, Google and production SMTP. Use the public project URL and publishable key only. Keep private credentials out of Docker build arguments.
3. Verify with two test accounts. Save a PDF as A, rename it, move it and reload on a second device. Confirm account B cannot list, download or remove A's file. Delete only the test files.

## Deploy the full project to Render

Use **New → Blueprint** in the Render dashboard. Connect the website repository, choose the branch containing `render.yaml` (currently `feat/cobalt-studio`) and review the proposed single Docker web service. No separate backend, static export or start command is needed. The template uses Singapore and the free plan for initial evaluation. A web service has a public address, so keep sensitive test data out of it. Free instances can sleep and may lack memory for simultaneous Chromium jobs. Measure real usage before choosing production capacity.

Supply the three values when prompted. Render passes public build arguments into the Dockerfile.

| Variable | Value |
| --- | --- |
| NEXT_PUBLIC_SUPABASE_URL | Your Supabase project URL |
| NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY | The browser-safe publishable key, never a service-role key |
| SHARED_LINK_SERVER_FETCH_ENABLED | Use `false` by default. Only use `true` with permission for automated retrieval from both the source and host. |

Leave split-origin, Chromium path, PORT and CLOUD_PDF_ORIGIN overrides unset. The service uses the host port, bundled Chromium and loopback for server printing. Keep SITE_PUBLIC_URL unset for evaluation. Set the Supabase Site URL to the final HTTPS origin, add the exact `https://YOUR-HOST/auth/callback` redirect and keep the Google OAuth client callback pointing at Supabase. Rebuild after any public build variable changes. Automatic code deploys are off. Deploy reviewed revisions manually.

From the repository root, verify the deployed URL with synthetic data. Replace the example origin and choose the expected mode (`disabled` or `enabled`).

```sh
npm ci
npx playwright install chromium
node scripts/check-deployment.mjs https://YOUR-HOST disabled
```

The check confirms the server mode and prints through the real browser preview. It does not contact ChatGPT or write user files. When authorized, separately test a public share from the homepage and check the first and last messages. Verify cloud saving with your own signed-in test account. A green health check alone cannot prove upstream access. If a share is inaccessible, use a supported file export instead.

## Build and run a private preview

Export NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in the build shell. Rebuild when they change. Leave SITE_PUBLIC_URL unset until the public release is approved.

```sh
docker build --build-arg NEXT_PUBLIC_SUPABASE_URL --build-arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY -t cobalt:preview .
docker run --init --name cobalt --restart unless-stopped --shm-size=1g -d -p 127.0.0.1:3000:3000 -e SHARED_LINK_SERVER_FETCH_ENABLED=false cobalt:preview
curl -fsS http://127.0.0.1:3000/api/health
curl -fsS http://127.0.0.1:3000/api/shared-link/inspect
```

Expect status ok and retrieval disabled-by-default for the command above. Leave retrieval disabled on hosts that do not permit it. Keep preview access restricted. Configure HTTPS termination, a 120-second or longer proxy timeout, a 4 MiB request ceiling on /api/files, and an IP-based edge limit on both POST routes. Restrict outbound connections to public destinations, block cloud metadata and private networks at the host, and keep the renderer's loopback access to the same app. Do not log bodies, authorization headers or share URLs.

The application limits retrieval to 30 starts per minute per process, cloud rendering to 10 attempts per account per minute, two concurrent renders per process and one per account. Use shared rate limits before scaling beyond one replica. Storage rejects new uploads at 500 PDFs or 500 MiB already stored per account, with a 50 MiB per-file cap. This threshold uses existing usage, so the last upload or concurrent uploads can cross it. Configure provider billing alerts and monitor capacity, HTTP 429/5xx responses, renderer timeouts and missing-image counts.

On a direct network ensure public DNS and HTTPS work. On a network requiring a managed outbound proxy, supply NODE_USE_ENV_PROXY=1, HTTPS_PROXY and NO_PROXY=localhost,127.0.0.1 at runtime. Use a trusted proxy that blocks private destinations. SHARED_LINK_PROXY separately configures Chromium share retrieval when necessary. The cloud image proxy transport accepts only the exact images.openai.com hostname over HTTPS, with no redirects. Other images use the public-address checked transport.

## Release gate

Test a short and a long public share, a PDF with images, a diagram and an assistant-only export. Compare the downloaded cloud PDF against the preview. Check guest, email, Google login and recovery flows. Verify nested folders, keyboard controls, moves, bulk deletion and isolation. Test at expected concurrency before opening access. To publish the sitemap, rebuild with --build-arg SITE_PUBLIC_URL=https://your-domain.example using your actual hostname. Review terms, retention and privacy with the site operator before launch.

Keep the prior image tag for rollback. To revert, switch traffic to that image and leave the additive migration in place. Older versions show original object labels. Do not delete the bucket or overwrite stored objects.
