# Readwise Retro

This simple application fetches article links from your Readwise Reader inbox and archives them when you open the original article in a new tab.
Powered by a Python service using Bottle and a Typescript React frontend. PRs and issues are welcome!

## Running

Create a `.env` file with your [Readwise access token](https://readwise.io/access_token):

```shell
echo "READWISE_TOKEN=<your token>" > .env
make deploy   # build the image and (re)start the container
```

Then open http://localhost:3210. The container restarts automatically unless you stop it. Other targets: `make logs`, `make status`, `make stop`, `make help`.

<details><summary>Without make</summary>

```shell
docker build -t readwise-retro .
docker run -d --name readwise-retro --restart unless-stopped \
  -p 127.0.0.1:3210:8080 --env-file .env readwise-retro
```
</details>

## Development

Development runs against `dev/fake_readwise.py`, an in-memory fake of the Readwise API, so
clicking around never archives anything in your real inbox. Needs [just](https://just.systems),
[uv](https://docs.astral.sh/uv/) and Node.

```shell
just setup                    # once per clone: check commit subjects with a git hook
just dev                      # fake Readwise + API + Vite; prints the URL (default :5173)
just dev scenario=rate-limit  # or: empty, html-500, unauthorized, archive-404, archive-500, timeout, malformed-items, library
just check                    # lint, typecheck, tests and build, same as CI
```

![alt text](docs/preview.png "Readwise Retro UI Preview")
