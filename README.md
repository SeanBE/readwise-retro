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

```shell
READWISE_TOKEN=<your token> python api.py   # API on :8080
cd frontend && npm install && npm run dev  # Vite dev server, proxies /api to :8080
```

![alt text](docs/preview.png "Readwise Retro UI Preview")
