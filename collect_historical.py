import json
import time
import urllib.parse
import urllib.request
import urllib.error
from datetime import date, timedelta, datetime, timezone
from pathlib import Path


# -----------------------------
# Configuration
# -----------------------------

BASE_URL = (
    "https://api.bsky.app/xrpc/"
    "app.bsky.feed.searchPostsV2"
)

START_DATE = date(2026, 9, 30)
END_DATE = date(2026, 10, 29)

OUTPUT_FILE = Path("data/historical_raw_posts.jsonl")

QUERY = "the"
PAGE_LIMIT = 100
MAX_PAGES_PER_DAY = 100


# -----------------------------
# Request helper
# -----------------------------
def search_posts(since, until, cursor=None):
    params = {
        "q": QUERY,
        "sort": "latest",
        "limit": 100,
        "since": since,
        "until": until,
    }

    if cursor:
        params["cursor"] = cursor

    url = (
        "https://api.bsky.app/xrpc/"
        "app.bsky.feed.searchPosts?"
        + urllib.parse.urlencode(params)
    )

    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": "SentiTrend/1.0",
            "Accept": "application/json",
        },
    )

    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)
# -----------------------------
# Extract post information
# -----------------------------

def extract_post(post):
    record = post.get("record") or {}

    # Prefer normal Bluesky text.
    text = record.get("text", "").strip()

    # Bridged posts may store their original text separately.
    if not text:
        text = record.get("bridgyOriginalText", "").strip()

    # Skip posts without usable text.
    if not text:
        return None

    created_at = record.get("createdAt")

    if not created_at:
        return None

    uri = post.get("uri")

    if not uri:
        return None

    author_data = post.get("author") or {}

    labels = author_data.get("labels") or []
    is_bridged = any(
        label.get("val") == "bridged-from-bridgy-fed-web"
        for label in labels
    )

    return {
        "uri": uri,
        "text": text,
        "created_at": created_at,
        "author": author_data.get("handle", "unknown"),
        "source": (
            "bluesky_bridged"
            if is_bridged
            else "bluesky_historical_search"
        ),
    }

# -----------------------------
# Main collection process
# -----------------------------

def main():
    OUTPUT_FILE.parent.mkdir(parents=True, exist_ok=True)

    collected = {}
    failed_days = []

    total_days = (END_DATE - START_DATE).days + 1

    print(f"Historical collection: {START_DATE} to {END_DATE}")
    print(f"Output: {OUTPUT_FILE}")
    print(f"Days to search: {total_days}")
    print("-" * 60)

    current_day = START_DATE

    while current_day <= END_DATE:
        next_day = current_day + timedelta(days=1)

        since = current_day.isoformat()
        until = next_day.isoformat()

        print(f"\nSearching {since}...")

        cursor = None
        pages = 0
        day_count = 0

        try:
            while pages < MAX_PAGES_PER_DAY:
                result = search_posts(
                    since=since,
                    until=until,
                    cursor=cursor,
                )

                posts = result.get("posts", [])
                pages += 1

                for raw_post in posts:
                    post = extract_post(raw_post)

                    if post is None:
                        continue

                    # Keep only posts whose actual timestamp is in
                    # the requested UTC day.
                    try:
                        timestamp = datetime.fromisoformat(
                            post["created_at"].replace("Z", "+00:00")
                        )

                        if timestamp.tzinfo is None:
                            timestamp = timestamp.replace(
                                tzinfo=timezone.utc
                            )

                        timestamp = timestamp.astimezone(timezone.utc)

                    except (ValueError, TypeError):
                        continue

                    if timestamp.date() != current_day:
                        continue

                    post["created_at"] = timestamp.isoformat()

                    if post["uri"] not in collected:
                        collected[post["uri"]] = post
                        day_count += 1

                cursor = result.get("cursor")

                if not cursor or not posts:
                    break

                time.sleep(0.2)

            print(
                f"  Valid posts: {day_count} "
                f"(pages checked: {pages})"
            )

        except urllib.error.HTTPError as error:
            print(f"  HTTP error for {since}: {error.code}")
            failed_days.append(since)

            if error.code == 429:
                print("  Rate limited. Stopping to avoid repeated requests.")
                break

        except Exception as error:
            print(f"  Error for {since}: {error}")
            failed_days.append(since)

        current_day += timedelta(days=1)
        time.sleep(0.3)

    # Write the collected records.
    with OUTPUT_FILE.open("w", encoding="utf-8") as file:
        for post in sorted(
            collected.values(),
            key=lambda item: item["created_at"],
        ):
            file.write(json.dumps(post, ensure_ascii=False) + "\n")

    # Report actual daily coverage.
    daily_counts = {}

    for post in collected.values():
        day = post["created_at"][:10]
        daily_counts[day] = daily_counts.get(day, 0) + 1

    print("\n" + "=" * 60)
    print("COLLECTION SUMMARY")
    print("=" * 60)
    print(f"Unique posts collected: {len(collected)}")
    print(f"Output file: {OUTPUT_FILE.resolve()}")

    print("\nPosts per day:")

    day = START_DATE
    while day <= END_DATE:
        key = day.isoformat()
        print(f"{key}: {daily_counts.get(key, 0)}")
        day += timedelta(days=1)

    if failed_days:
        print("\nDays with errors:")
        for failed_day in failed_days:
            print(f"  {failed_day}")

    print("\nCollection finished.")
    print("Check the daily counts before processing sentiment.")


if __name__ == "__main__":
    main()