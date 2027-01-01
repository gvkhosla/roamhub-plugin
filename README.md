# RoamHub

Find plugins for Pi Roam inside Pi, see what they can touch, install them, and have your agent make them your own. It is [roamhub.dev](https://roamhub.dev), without leaving Pi.

```sh
pi-roam plugin install git:github.com/gvkhosla/roamhub-plugin
```

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/app-dark.webp"><img src="docs/app-light.webp" alt="RoamHub in Pi Roam: a search, what is trending today with an Install button on each, and collections." width="900"></picture>

- **Look around.** What is trending today, the newest, collections and every kind. Or search, or paste a link from X, GitHub, npm or RoamHub.
- **See what it can touch.** Before you install, its code is read: commands, files, the internet, keys, your agents. Install names the very version that was read.
- **Keep it up to date.** What you have says when a newer version is out, and what the new one can touch that yours can't.
- **Make it mine.** Say what should be different. Your agent gets the code in a session of its own and starts from there. If the licence allows no copy, it builds a new one from the idea.
- **Share it.** Record a short clip and take a draft of the post to X. You post it yourself.

Your agent can look around, read plugins and make your own versions too. It is told to install nothing without your yes, and the tools here can't install.

Made by Geet Khosla for the community. Pi is a trademark of Earendil Inc. This project is not affiliated with, endorsed by, or sponsored by Earendil Inc.

## What to know

- "What it can touch" is worked out by reading the code for signs, in the same way and the same words as on the site, but on your computer and for the very version you get. It says when a plugin uses packages or has parts that weren't read. It can still miss things, and finding nothing is no promise that a plugin is safe. An installed plugin runs with your rights on this computer, so get plugins from people you trust.
- Nothing of a plugin runs while it is read, downloaded or copied. It runs once you have pressed Install.
- You get the version whose code was read, or none. Later ones come only when you press Update.
- A plugin that needs packages from outside npm can't be downloaded.
- Your own version leaves out files that would steer your agent or npm, such as `AGENTS.md` and `.npmrc`. They stay in its first commit.
- Only the Pi's owners can use the app, and only agents that may work on This device can use the tools.
- Needs `git`, and `npm` for plugins that use packages.

## What it reads and sends

It sends no data of yours anywhere, and counts nothing. Your Pi asks these places, which see its internet address as they would see a browser's:

| Where | For what | When |
| --- | --- | --- |
| roamhub.dev | the list: `plugins.json`, `live.js`, `collections.json` | when the app or an agent uses it, at most every 30 minutes |
| GitHub | a plugin's code, its picture, its version | when a plugin is shown or opened, or you have it |
| npm | the project behind a package's link; packages a plugin needs | when you paste the link, or open a plugin that needs them |
| X | the text of a post | when you paste its link |
| the site a link names | where a short link leads | when a post or your search holds one |

The search itself runs on your computer.

## Where things are

- `~/pi-remixes`: your own versions, a git repository each. Its first commit is the original, so a diff shows what you changed.
- `~/pi-plugins`: plugins Pi runs from a folder. Remove a plugin in Pi before you delete its folder.
- `~/.cache/khosla-remix`: the last list, and downloads. Safe to delete. Downloads are cleared after a week without use.

## Licence

MIT. The plugins it shows belong to their makers, each under its own licence.
