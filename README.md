# snapsandvisions

Concert photography portfolio for Muhamed Talić, with a password-protected admin page for adding and arranging photos without touching code.

- Public site: `/` (Home, Concerts, Crowd & Venue, Portraits, About, Work with me, Contact)
- Photo admin: `/admin`

## How it is built

One small Node.js server (`server.js`) with no database. Everything lives in one data folder:

```
data/
  photos/          the photos as plain JPG files (large + "-t" thumbnail), plus about.jpg
  photos.json      artist, date, gallery, order, home page pick and framing for each photo
  settings.json    booking email, Instagram handle, location, bio
  messages.json    booking requests sent through the contact form
```

Moving to another host means copying the `data` folder and starting the container there.

## Settings (environment variables)

| Variable | Needed | What it does |
| --- | --- | --- |
| `ADMIN_PASSWORD` | yes | Password for `/admin`. Pick a long one. |
| `DATA_DIR` | no | Where the data folder is. Defaults to `./data` (`/data` in Docker). |
| `PORT` | no | Defaults to `3000`. |
| `SITE_URL` | no | Full address of the site, such as `https://example.com`. Used for the photo shown when someone shares the link. Normally detected by itself. |
| `MAIL_USER`, `MAIL_PASS` | no | Mailbox that sends each booking request to the booking email in Settings. For Gmail, use the address and an [app password](https://myaccount.google.com/apppasswords), not the normal password. Without these, requests only show in the admin. |
| `MAIL_HOST`, `MAIL_PORT` | no | Mail server. Defaults to Gmail (`smtp.gmail.com`, `465`). |
| `SESSION_SECRET` | no | Signs the admin login cookie. Defaults to a value derived from the password. |

## Run with Docker

```sh
docker build -t snapsandvisions .
docker run -d --name snapsandvisions -p 3000:3000 \
  -e ADMIN_PASSWORD='choose-a-long-password' \
  -v /srv/snapsandvisions/data:/data \
  snapsandvisions
```

The `data` folder (photos and settings) is not in the git repository, so get it from Muhamed. Copy it to `/srv/snapsandvisions/data` first so the site starts with the photos already arranged.
The container runs as the `node` user (uid 1000), so that folder must be writable by uid 1000: `chown -R 1000:1000 /srv/snapsandvisions/data`.

### On a k3s cluster

Follow the [k3s deployment guide](deploy/k3s/README.md) to build the image, start a single writer with persistent storage, import photos, and enable HTTPS through NGINX and cert-manager.

## Run without Docker

```sh
npm install
ADMIN_PASSWORD='choose-a-long-password' npm start
```

## Try it on a Windows PC

Install the LTS version of Node.js from https://nodejs.org, extract the zip, and double-click `start-on-windows.bat`. It asks for an admin password and opens http://localhost:3000. Changes are saved in the `data` folder.

## Using the admin page

1. Go to `/admin` and log in.
2. Pick a gallery (On Stage, Crowd & Venue, or Portraits for band shoots), type the artist, and drop photos in. They are resized in the browser (2500px for viewing, 900px thumbnails) and the date is read from each photo's camera data.
3. Drag photos to reorder them (arrow buttons on a phone), or press **Auto-arrange** to mix colour and black-and-white about two to one with similar moods side by side.
4. Press **Hidden from home** or **On home page** on a photo to show or hide it on the home page, and press **Arrange on the home page** to drag the photos around on the home page itself (this works while you are logged in, and visitors never see it). Press **Frame** to change its tile size, zoom, position or rotation. Photos show uncropped unless you change this.
5. Settings: booking email, Instagram, location, the bio and the About photo.
6. Booking requests from the contact form appear under **Booking requests**, and are emailed too once `MAIL_USER` and `MAIL_PASS` are set.
7. **Rename an artist**, above your photos, changes a name on all their photos at once.

## Updating

Stop the site, copy the new files over the old ones and start it again. Leave your `data` folder alone: it holds your photos and how you arranged them.

## Backups

Back up the `data` folder. Your originals on your PC stay the master copies.
