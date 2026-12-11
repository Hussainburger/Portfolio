# Setting up your dashboard (one time, about 10 minutes)

Your dashboard lives at **https://hussainburger.github.io/Portfolio/admin/**.
It needs a free **Supabase** account to store your projects, images, messages and visit stats.
You only do this once. After that you never need to upload files to GitHub again.

---

## 1. Create a free Supabase project

1. Go to **https://supabase.com** and click **Start your project**. Sign in with your GitHub account (easiest).
2. Click **New project**.
   - **Name:** `portfolio`
   - **Database password:** click *Generate a password* and save it somewhere safe (you'll rarely need it).
   - **Region:** pick the closest one to you, for example *Singapore* or *Mumbai*.
   - Plan: **Free**.
3. Click **Create new project** and wait a minute or two until it's ready.

## 2. Create the database (copy, paste, run)

1. In this GitHub repo, open the file **`supabase/setup.sql`**, click the **Copy raw file** button (the two-squares icon at the top right of the file).
2. In Supabase, click **SQL Editor** in the left menu, then **New query**.
3. Paste everything and click **Run**. You should see *"Success. No rows returned"*.

> The file already lists `hussainburgerr@gmail.com` as the only admin. If you want to log in with a different email, change it on the line marked `>>> ADMIN <<<` before you click Run.

This also copies your current site text and your 9 sample projects into the database, so the site looks the same as before.

## 3. Create your login

1. In Supabase, go to **Authentication → Users**.
2. Click **Add user → Create new user**.
3. Enter your email (`hussainburgerr@gmail.com`) and a strong password. Tick **Auto Confirm User**. Click **Create user**.

Then lock the door so nobody else can sign up:

4. Go to **Authentication → Sign In / Providers** and turn **off** *Allow new users to sign up*. Save.
5. Go to **Authentication → URL Configuration**. Set **Site URL** to
   `https://hussainburger.github.io/Portfolio/admin/` and save. (This makes "Forgot password?" emails link back to your dashboard.)

## 4. Connect your website (the last time you edit GitHub)

1. In Supabase, click the **Connect** button at the top of the page (or go to **Project Settings → API Keys**).
2. Copy two things:
   - the **Project URL** (looks like `https://abcdefghijk.supabase.co`)
   - the **Publishable key** (starts with `sb_publishable_`)
3. In this GitHub repo, open **`config.js`**, click the pencil icon, and paste them between the quotes:

```js
window.SITE_CONFIG = {
  supabaseUrl: "https://abcdefghijk.supabase.co",
  supabaseKey: "sb_publishable_xxxxxxxxxxxxxxxx"
};
```

4. Click **Commit changes**. Wait about a minute for GitHub Pages to update.

> Both values are meant to be public, so it's fine that they're in the repo. **Never** paste the *secret* key (starts with `sb_secret_`) anywhere in the site.

## 5. Log in

Open **https://hussainburger.github.io/Portfolio/admin/**, log in with the email and password from step 3, and you're in.
Tip: bookmark it on your phone too, it works there.

---

## What you can do in the dashboard

| Section | What it's for |
|---|---|
| **Overview** | Visitors, project views, published projects, new messages, recent activity, quick buttons |
| **Projects** | Add, edit, delete, reorder; publish/unpublish or save as draft; category; description; tools; link; many images per project; pick cover and thumbnail |
| **Media** | Upload images and videos (drag and drop), folders, search, preview, copy link, see which files are unused, delete. Big images are automatically resized and converted to WebP so the site stays fast |
| **Messages** | Everything sent through the new contact form on your site. Read/unread, status (new / in progress / completed), archive, delete, reply by email |
| **Analytics** | Visits, unique visitors, page views, most-viewed projects, where visitors come from (search, social, other sites), devices, rough location, average time on site. Your own visits aren't counted |
| **Settings** | Profile picture, About text, tools, homepage intro, email, phone, social links, website title and SEO/share info, change password, download a backup |

## Good to know

- **Free plan limits:** 1 GB of image/video storage, 50 MB per file. Plenty for a portfolio if you keep videos short (or link to YouTube/Vimeo instead).
- **Sleeping projects:** Supabase may pause a free project after a week with no activity. Normal site visits usually keep it awake. If it ever pauses, your site falls back to the old `works.js` list until you open Supabase and click **Restore project**.
- **Backups:** Settings → *Download backup* saves a copy of all your text and project data. Do it once a month or so.
- **Forgot your password?** Use *Forgot password?* on the login screen, or reset it in Supabase under Authentication → Users.
