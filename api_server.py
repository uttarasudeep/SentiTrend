import json
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs

# --------------------------------------------------
# Configuration
# --------------------------------------------------
BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"

# Live pipeline output and historical dataset are deliberately separate.
DATA_FILE = DATA_DIR / "processed_posts.jsonl"
HISTORICAL_DATA_FILE = DATA_DIR / "historical_processed_posts.jsonl"

HOST = "127.0.0.1"
PORT = 8000
MAX_LIMIT = 500


# --------------------------------------------------
# Data loading
# --------------------------------------------------
def load_posts(file_path=None):
    """Load JSON objects from a JSONL file. Defaults to the live data file."""
    file_path = DATA_FILE if file_path is None else Path(file_path)

    if not file_path.exists():
        print(f"Warning: data file not found: {file_path}")
        return []

    posts = []
    try:
        with file_path.open("r", encoding="utf-8") as handle:
            for line_number, line in enumerate(handle, start=1):
                if not line.strip():
                    continue
                try:
                    post = json.loads(line)
                except json.JSONDecodeError:
                    print(f"Warning: invalid JSON at {file_path.name}:{line_number}")
                    continue
                if isinstance(post, dict):
                    posts.append(post)
    except OSError as error:
        print(f"Error reading {file_path}: {error}")

    return posts


# --------------------------------------------------
# Utilities
# --------------------------------------------------
def parse_timestamp(value):
    """Parse an ISO timestamp and normalize it to UTC."""
    if not isinstance(value, str) or not value.strip():
        return None

    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed.astimezone(timezone.utc)
    except (ValueError, OverflowError):
        return None


def get_sentiment(post):
    """Return a normalized sentiment label."""
    sentiment = post.get("sentiment", "Unknown")

    if not isinstance(sentiment, str):
        return "Unknown"

    sentiment = sentiment.strip().lower()

    if sentiment in {"positive", "negative", "neutral"}:
        return sentiment.capitalize()

    return "Unknown"
def get_topic(post):
    """Return a usable topic string."""
    topic = post.get("topic", "unknown")
    if topic is None:
        return "unknown"
    topic = str(topic).strip()
    return topic if topic else "unknown"


def empty_counts():
    return {"positive": 0, "negative": 0, "neutral": 0}


def add_sentiment(counts, sentiment):
    key = sentiment.lower()
    if key in counts:
        counts[key] += 1


def parse_positive_int(params, name, default, maximum):
    """Read and validate a positive integer query parameter."""
    raw = params.get(name, [str(default)])[0]
    try:
        value = int(raw)
    except (TypeError, ValueError):
        raise ValueError(f"{name} must be an integer")

    if value < 1:
        raise ValueError(f"{name} must be positive")

    return min(value, maximum)


# --------------------------------------------------
# Sentiment aggregations
# --------------------------------------------------


def get_daily_history(posts, days):
    """Return daily sentiment counts for the last N UTC calendar days."""
    now = datetime.now(timezone.utc)
    end_date = now.date()
    start_date = end_date - timedelta(days=days - 1)
    daily = defaultdict(empty_counts)

    for post in posts:
        # Support the actual historical dataset and live pipeline formats.
        timestamp_value = (
            post.get("created_at")
            or post.get("created_utc")
            or post.get("collected_utc")
            or post.get("date")
        )

        timestamp = parse_timestamp(timestamp_value)

        if timestamp is None:
            continue

        date_key = timestamp.date()

        if start_date <= date_key <= end_date:
            add_sentiment(daily[date_key.isoformat()], get_sentiment(post))

    trends = []
    observed_dates = 0

    for offset in range(days):
        date_key = (start_date + timedelta(days=offset)).isoformat()
        counts = daily.get(date_key, empty_counts())

        if sum(counts.values()) > 0:
            observed_dates += 1

        trends.append({
            "date": date_key,
            **counts
        })

    return {
        "days": days,
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "count": len(trends),
        "observed_dates": observed_dates,
        "trends": trends,
    }


def get_live_history(posts, hours):
    """
    Return sentiment counts grouped into five-minute UTC buckets.
    Uses collection time first so the chart reflects when the API received posts.
    """
    now = datetime.now(timezone.utc)
    start_time = now - timedelta(hours=hours)
    interval_seconds = 5 * 60
    buckets = defaultdict(empty_counts)

    for post in posts:
        timestamp = parse_timestamp(post.get("collected_utc"))
        if timestamp is None:
            timestamp = parse_timestamp(post.get("created_utc"))

        if timestamp is None or not (start_time <= timestamp <= now):
            continue

        epoch = int(timestamp.timestamp())
        bucket_epoch = (epoch // interval_seconds) * interval_seconds
        bucket_time = datetime.fromtimestamp(bucket_epoch, tz=timezone.utc)
        add_sentiment(buckets[bucket_time.isoformat()], get_sentiment(post))

    first_epoch = (
        int(start_time.timestamp()) // interval_seconds
    ) * interval_seconds
    last_epoch = (int(now.timestamp()) // interval_seconds) * interval_seconds

    trends = []
    for bucket_epoch in range(
        first_epoch, last_epoch + interval_seconds, interval_seconds
    ):
        bucket_time = datetime.fromtimestamp(bucket_epoch, tz=timezone.utc)
        key = bucket_time.isoformat()
        counts = buckets.get(key, empty_counts())
        trends.append({
            "time": key,
            **counts,
            "total": sum(counts.values()),
        })

    return {
        "hours": hours,
        "interval_minutes": 5,
        "start_time": start_time.isoformat(),
        "end_time": now.isoformat(),
        "count": len(trends),
        "posts_in_window": sum(item["total"] for item in trends),
        "trends": trends,
    }


# --------------------------------------------------
# HTTP handler
# --------------------------------------------------
class APIHandler(BaseHTTPRequestHandler):
    def send_json(self, data, status=200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        request = urlparse(self.path)
        params = parse_qs(request.query)
        path = request.path

        # Root endpoint
        if path == "/":
            self.send_json({
                "service": "SentiTrend API",
                "status": "running",
                "endpoints": {
                    "health": "/health",
                    "posts": "/api/posts",
                    "sentiment_summary": "/api/sentiment/summary",
                    "sentiment_trends": "/api/sentiment/trends",
                    "sentiment_history": "/api/sentiment/history?days=30",
                    "sentiment_live": "/api/sentiment/live?hours=24",
                    "topic_summary": "/api/topics/summary",
                },
            })
            return

        # Health endpoint
        if path == "/health":
            self.send_json({"status": "ok", "service": "SentiTrend API"})
            return

        # IMPORTANT: Historical endpoint loads the historical file directly.
        # It does not use DATA_FILE or the live pipeline file.
        if path == "/api/sentiment/history":
            try:
                days = parse_positive_int(params, "days", 30, 365)
            except ValueError as error:
                self.send_json({"error": str(error)}, 400)
                return

            historical_posts = load_posts(HISTORICAL_DATA_FILE)
            result = get_daily_history(historical_posts, days)
            result["data_source"] = HISTORICAL_DATA_FILE.name
            result["loaded_posts"] = len(historical_posts)
            self.send_json(result)
            return

        # Live endpoint reads only the current processed-post file.
        if path == "/api/sentiment/live":
            try:
                hours = parse_positive_int(params, "hours", 24, 168)
            except ValueError as error:
                self.send_json({"error": str(error)}, 400)
                return

            live_posts = load_posts(DATA_FILE)
            result = get_live_history(live_posts, hours)
            result["data_source"] = DATA_FILE.name
            result["loaded_posts"] = len(live_posts)
            self.send_json(result)
            return

        # Existing dashboard endpoints use the live processed-post file.
        posts = load_posts(DATA_FILE)

        if path == "/api/posts":
            sentiment_filter = params.get("sentiment", [None])[0]
            topic_filter = params.get("topic", [None])[0]

            if sentiment_filter is not None:
                sentiment_filter = sentiment_filter.strip().capitalize()
                if sentiment_filter not in {"Positive", "Negative", "Neutral"}:
                    self.send_json({
                        "error": "sentiment must be Positive, Negative, or Neutral"
                    }, 400)
                    return

            if topic_filter is not None:
                topic_filter = topic_filter.strip().casefold()
                if not topic_filter:
                    self.send_json({"error": "topic cannot be empty"}, 400)
                    return

            filtered = posts
            if sentiment_filter:
                filtered = [
                    post for post in filtered
                    if get_sentiment(post) == sentiment_filter
                ]
            if topic_filter:
                filtered = [
                    post for post in filtered
                    if get_topic(post).casefold() == topic_filter
                ]

            try:
                limit = int(params.get("limit", ["100"])[0])
                offset = int(params.get("offset", ["0"])[0])
            except ValueError:
                self.send_json({
                    "error": "limit and offset must be integers"
                }, 400)
                return

            if limit < 1:
                self.send_json({"error": "limit must be positive"}, 400)
                return
            if offset < 0:
                self.send_json({"error": "offset cannot be negative"}, 400)
                return

            limit = min(limit, MAX_LIMIT)
            # Return newest records first, then paginate.
            page = list(reversed(filtered))[offset:offset + limit]
            self.send_json({
                "count": len(page),
                "total_filtered": len(filtered),
                "limit": limit,
                "offset": offset,
                "posts": page,
            })
            return

        if path == "/api/sentiment/summary":
            counts = Counter(get_sentiment(post) for post in posts)
            scores = [
                post["compound_score"]
                for post in posts
                if isinstance(post.get("compound_score"), (int, float))
                and not isinstance(post.get("compound_score"), bool)
            ]
            self.send_json({
                "total_posts": len(posts),
                "positive": counts.get("Positive", 0),
                "negative": counts.get("Negative", 0),
                "neutral": counts.get("Neutral", 0),
                "unknown": counts.get("Unknown", 0),
                "average_compound_score": (
                    round(sum(scores) / len(scores), 4) if scores else 0.0
                ),
            })
            return

        if path == "/api/sentiment/trends":
            daily = defaultdict(Counter)
            for post in posts:
                timestamp = parse_timestamp(
                    post.get("created_utc") or post.get("collected_utc")
                )
                if timestamp is not None:
                    daily[timestamp.date().isoformat()][get_sentiment(post)] += 1

            trends = [{
                "date": date_key,
                "positive": counts.get("Positive", 0),
                "negative": counts.get("Negative", 0),
                "neutral": counts.get("Neutral", 0),
            } for date_key, counts in sorted(daily.items())]

            self.send_json({"count": len(trends), "trends": trends})
            return

        if path == "/api/topics/summary":
            topic_counts = defaultdict(Counter)
            for post in posts:
                topic_counts[get_topic(post)][get_sentiment(post)] += 1

            topics = [{
                "topic": topic,
                "total_posts": sum(counts.values()),
                "positive": counts.get("Positive", 0),
                "negative": counts.get("Negative", 0),
                "neutral": counts.get("Neutral", 0),
                "unknown": counts.get("Unknown", 0),
            } for topic, counts in sorted(topic_counts.items())]

            self.send_json({"count": len(topics), "topics": topics})
            return

        self.send_json({
            "error": "Endpoint not found",
            "available_endpoints": [
                "/", "/health", "/api/posts", "/api/sentiment/summary",
                "/api/sentiment/trends", "/api/sentiment/history",
                "/api/sentiment/live", "/api/topics/summary",
            ],
        }, 404)

    def log_message(self, format, *args):
        print(f"API: {format % args}")


if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), APIHandler)
    print(f"SentiTrend API running at http://localhost:{PORT}")
    print(f"Live posts file: {DATA_FILE}")
    print(f"Historical posts file: {HISTORICAL_DATA_FILE}")

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping SentiTrend API...")
    finally:
        server.server_close()
