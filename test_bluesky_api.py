
import json
import urllib.parse
import urllib.request
import urllib.error

BASE_URL = (
    "https://api.bsky.app/xrpc/"
    "app.bsky.feed.searchPostsV2"
)

params = {
    "query": "the",
    "sort": "recent",
    "limit": 5,
    "since": "2026-10-17",
    "until": "2026-10-18",
    "allTime": "true",
}

url = BASE_URL + "?" + urllib.parse.urlencode(params)

request = urllib.request.Request(
    url,
    headers={
        "User-Agent": "SentiTrend/1.0",
        "Accept": "application/json",
    },
)

try:
    with urllib.request.urlopen(request, timeout=30) as response:
        data = json.load(response)

    posts = data.get("posts", [])

    print("Posts returned:", len(posts))
    print("Cursor available:", bool(data.get("cursor")))
    print("\nFirst two raw posts:")

    for post in posts[:2]:
        print(json.dumps(post, indent=2, ensure_ascii=False))

except urllib.error.HTTPError as error:
    print("HTTP status:", error.code)
    print("Response:", error.read().decode("utf-8", errors="replace"))

except Exception as error:
    print("Error:", repr(error))
