# Readwise Retro

A keyboard-driven, amber-terminal triage screen for your Readwise Reader inbox. Open an article in a new tab and it's archived, so it's off the list when you come back; archive without opening; undo any of it.
Powered by a Python service using Bottle and a Typescript React frontend. PRs and issues are welcome!

## Running

Create a `.env` file with your [Readwise access token](https://readwise.io/access_token):

```shell
echo "READWISE_TOKEN=<your token>" > .env
just deploy   # build the image and (re)start the container
```

Then open http://localhost:3210. The container restarts automatically unless you stop it. Needs [just](https://just.systems) and Docker. Other recipes: `just logs`, `just status`, `just stop`; `just` lists them all.

<details><summary>Without just</summary>

```shell
docker build -t readwise-retro .
docker run -d --name readwise-retro --restart unless-stopped \
  -p 127.0.0.1:3210:8080 --env-file .env readwise-retro
```
</details>

## Keys

| Key | Action |
| --- | --- |
| `o` / `↵` | open in a new tab and archive it (clicking a title does the same; cmd-click opens it in the background) |
| `e` | archive without opening |
| `u` | undo the last archive |
| `j` `k` / `↓` `↑`, `g` `G` | move the selection, jump to first / last |
| `s` | sort newest / oldest first |
| `r` | refresh |
| `?` | help |

## Development

Development runs against `dev/fake_readwise.py`, an in-memory fake of the Readwise API, so
clicking around never archives anything in your real inbox. Needs [just](https://just.systems),
[uv](https://docs.astral.sh/uv/) and Node.

```shell
just setup                    # after cloning or pulling: git hook, frontend packages, Python tools; safe to rerun
just dev                      # fake Readwise + API + Vite; prints the URL (default :5173)
just dev scenario=library     # varied, realistic articles
just dev scenario=rate-limit  # or: empty, html-500, unauthorized, archive-404, archive-500, timeout, malformed-items
just check                    # lint, typecheck, tests and build, same as CI
```

![Readwise Retro: an amber terminal-style list of articles with one selected](docs/preview.png "Readwise Retro UI Preview")
