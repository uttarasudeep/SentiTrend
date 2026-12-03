
import json
from pathlib import Path
from collections import Counter, defaultdict

from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer

# Input and output files
INPUT_FILE = Path("data/historical_raw_posts.jsonl")
OUTPUT_FILE = Path("data/historical_processed_posts.jsonl")
DAILY_FILE = Path("data/historical_daily_sentiment.json")

analyzer = SentimentIntensityAnalyzer()


def classify_sentiment(compound):
    if compound >= 0.05:
        return "positive"
    elif compound <= -0.05:
        return "negative"
    return "neutral"


def main():
    if not INPUT_FILE.exists():
        print(f"ERROR: Input file not found: {INPUT_FILE}")
        return

    seen_uris = set()
    daily_counts = defaultdict(Counter)
    processed_posts = []
    invalid_count = 0
    duplicate_count = 0
    empty_count = 0

    with INPUT_FILE.open("r", encoding="utf-8") as file:
        for line in file:
            try:
                post = json.loads(line)
            except json.JSONDecodeError:
                invalid_count += 1
                continue

            text = (post.get("text") or "").strip()
            created_at = post.get("created_at")
            uri = post.get("uri")

            if not text or not created_at:
                empty_count += 1
                continue

            if uri:
                if uri in seen_uris:
                    duplicate_count += 1
                    continue
                seen_uris.add(uri)

            date = created_at[:10]

            # VADER sentiment analysis
            scores = analyzer.polarity_scores(text)
            compound = scores["compound"]
            sentiment = classify_sentiment(compound)

            result = {
                "uri": uri,
                "text": text,
                "created_at": created_at,
                "date": date,
                "author": post.get("author", "unknown"),
                "source": post.get("source", "bluesky_historical_search"),
                "sentiment": sentiment,
                "compound": compound,
            }

            processed_posts.append(result)
            daily_counts[date][sentiment] += 1

    # Write individual processed posts
    with OUTPUT_FILE.open("w", encoding="utf-8") as file:
        for post in processed_posts:
            file.write(json.dumps(post, ensure_ascii=False) + "\n")

    # Write daily sentiment summary
    daily_summary = []

    for date in sorted(daily_counts):
        counts = daily_counts[date]
        daily_summary.append({
            "date": date,
            "positive": counts["positive"],
            "negative": counts["negative"],
            "neutral": counts["neutral"],
            "total": sum(counts.values()),
        })

    with DAILY_FILE.open("w", encoding="utf-8") as file:
        json.dump(daily_summary, file, indent=2)

    print("\nHistorical sentiment processing completed!")
    print(f"Input records:       {sum(1 for _ in INPUT_FILE.open(encoding='utf-8'))}")
    print(f"Processed posts:     {len(processed_posts)}")
    print(f"Duplicates skipped:  {duplicate_count}")
    print(f"Empty posts skipped: {empty_count}")
    print(f"Invalid lines:       {invalid_count}")
    print(f"Processed posts:     {OUTPUT_FILE}")
    print(f"Daily summary:       {DAILY_FILE}")

    print("\nDaily sentiment counts:")
    print(f"{'Date':<12} {'Positive':>9} {'Negative':>9} {'Neutral':>9} {'Total':>7}")

    for row in daily_summary:
        print(
            f"{row['date']:<12} "
            f"{row['positive']:>9} "
            f"{row['negative']:>9} "
            f"{row['neutral']:>9} "
            f"{row['total']:>7}"
        )


if __name__ == "__main__":
    main()
