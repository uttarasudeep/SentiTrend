/**
 * SentiTrend API Service Layer
 * Supports Mock Data and Live Backend (api_server.py)
 */

import {
  mockHealth,
  mockPosts,
  mockSentimentSummary,
  mockSentimentTrends,
  mockTopicSummary,
} from '../data/mockData';

// --------------------------------------------------
// 1. Configuration
// --------------------------------------------------

const BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000'
).replace(/\/+$/, '');

let useMockData = import.meta.env.VITE_USE_MOCK === 'true';
let simulateError = false;

// --------------------------------------------------
// 2. Mock Mode Controls
// --------------------------------------------------

export const setMockMode = (enabled) => {
  useMockData = enabled;
};

export const getMockMode = () => useMockData;

export const setSimulateError = (enabled) => {
  simulateError = enabled;
};

export const getSimulateError = () => simulateError;

// --------------------------------------------------
// 3. Helpers
// --------------------------------------------------

const mockDelay = (ms = 250) =>
  new Promise((resolve) => setTimeout(resolve, ms));

const checkSimulatedError = (message) => {
  if (simulateError) {
    throw new Error(message);
  }
};

async function fetchJSON(path) {
  const response = await fetch(`${BASE_URL}${path}`);

  if (!response.ok) {
    throw new Error(
      `API request failed (${response.status} ${response.statusText}): ${path}`
    );
  }

  return response.json();
}

// --------------------------------------------------
// 4. Health Check
// GET /health
// --------------------------------------------------

export async function getHealth() {
  checkSimulatedError('SentiTrend API server unreachable');

  if (useMockData) {
    await mockDelay(150);
    return { ...mockHealth };
  }

  try {
    return await fetchJSON('/health');
  } catch (error) {
    throw new Error(`Failed to connect to SentiTrend backend: ${error.message}`);
  }
}

// --------------------------------------------------
// 5. Sentiment Summary
// GET /api/sentiment/summary
// --------------------------------------------------

export async function getSentimentSummary() {
  checkSimulatedError('Could not retrieve sentiment summary');

  if (useMockData) {
    await mockDelay(200);
    return { ...mockSentimentSummary };
  }

  return fetchJSON('/api/sentiment/summary');
}

// --------------------------------------------------
// 6. General Sentiment Trends
// GET /api/sentiment/trends
// --------------------------------------------------

export async function getSentimentTrends() {
  checkSimulatedError('Could not retrieve sentiment trends');

  if (useMockData) {
    await mockDelay(250);
    return { ...mockSentimentTrends };
  }

  return fetchJSON('/api/sentiment/trends');
}

// --------------------------------------------------
// 7. Historical Sentiment
// GET /api/sentiment/history?days=30
// Reads historical sentiment data from the backend.
// --------------------------------------------------

export async function getSentimentHistory(days = 30) {
  checkSimulatedError('Could not retrieve historical sentiment');

  if (useMockData) {
    await mockDelay(200);
    return { ...mockSentimentTrends };
  }

  const safeDays = Math.max(1, Math.min(365, Number(days) || 30));

  return fetchJSON(
    `/api/sentiment/history?days=${safeDays}`
  );
}

// --------------------------------------------------
// 8. Live Sentiment
// GET /api/sentiment/live?hours=24
// Reads live sentiment data from the backend.
// --------------------------------------------------

export async function getSentimentLive(hours = 24) {
  checkSimulatedError('Could not retrieve live sentiment');

  if (useMockData) {
    await mockDelay(200);

    return {
      hours,
      interval_minutes: 5,
      trends: [],
    };
  }

  const safeHours = Math.max(1, Math.min(168, Number(hours) || 24));

  return fetchJSON(
    `/api/sentiment/live?hours=${safeHours}`
  );
}

// --------------------------------------------------
// 9. Topic Summary
// GET /api/topics/summary
// --------------------------------------------------

export async function getTopicSummary() {
  checkSimulatedError('Could not retrieve topic analytics');

  if (useMockData) {
    await mockDelay(250);
    return { ...mockTopicSummary };
  }

  return fetchJSON('/api/topics/summary');
}

// --------------------------------------------------
// 10. Recent Posts
// GET /api/posts
// --------------------------------------------------

export async function getPosts({
  limit = 10,
  offset = 0,
  sentiment = null,
  topic = null,
} = {}) {
  checkSimulatedError('Could not fetch post stream');

  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 10));
  const safeOffset = Math.max(0, Number(offset) || 0);

  // Mock mode
  if (useMockData) {
    await mockDelay(300);

    let filtered = [...mockPosts];

    if (sentiment && sentiment !== 'All') {
      filtered = filtered.filter(
        (post) =>
          post.sentiment?.toLowerCase() === sentiment.toLowerCase()
      );
    }

    if (topic && topic !== 'All') {
      filtered = filtered.filter(
        (post) =>
          post.topic?.toLowerCase() === topic.toLowerCase()
      );
    }

    const totalFiltered = filtered.length;
    const page = filtered.slice(
      safeOffset,
      safeOffset + safeLimit
    );

    return {
      count: page.length,
      total_filtered: totalFiltered,
      limit: safeLimit,
      offset: safeOffset,
      posts: page,
    };
  }

  // Live backend mode
  const params = new URLSearchParams({
    limit: String(safeLimit),
    offset: String(safeOffset),
  });

  if (sentiment && sentiment !== 'All') {
    params.set('sentiment', sentiment);
  }

  if (topic && topic !== 'All') {
    params.set('topic', topic);
  }

  return fetchJSON(`/api/posts?${params.toString()}`);
}