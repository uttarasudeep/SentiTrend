
import React, { useState, useEffect, useMemo, useCallback } from 'react';

import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import SummaryMetrics from './components/SummaryMetrics';
import SentimentTrendChart from './components/SentimentTrendChart';
import SentimentDistributionBars from './components/SentimentDistributionBars';
import TopicRankedList from './components/TopicRankedList';
import FilterBar from './components/FilterBar';
import RecentPostsFeed from './components/RecentPostsFeed';
import Pagination from './components/Pagination';
import {
  MetricsSkeleton,
  PanelSkeleton,
  FeedSkeleton,
} from './components/LoadingState';
import ErrorState from './components/ErrorState';

import {
  getHealth,
  getSentimentSummary,
  getSentimentTrends,
  getSentimentHistory,
  getSentimentLive,
  getTopicSummary,
  getPosts,
  setMockMode,
  getMockMode,
  setSimulateError,
  getSimulateError,
} from './services/api';

export default function App() {
  // --------------------------------------------------
  // Navigation and layout
  // --------------------------------------------------

  const [activeTab, setActiveTab] = useState('overview');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  // --------------------------------------------------
  // Data states
  // --------------------------------------------------

  const [health, setHealth] = useState(null);

  const [summary, setSummary] = useState(null);
  const [trends, setTrends] = useState(null);

  // Historical and live sentiment are kept separate.
  const [historicalTrends, setHistoricalTrends] = useState(null);
  const [liveTrends, setLiveTrends] = useState(null);

  const [topicSummary, setTopicSummary] = useState(null);
  const [allPosts, setAllPosts] = useState([]);
  const [totalFiltered, setTotalFiltered] = useState(0);

  // --------------------------------------------------
  // Loading and status
  // --------------------------------------------------

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);

  const [isMock, setIsMock] = useState(getMockMode());
  const [isSimulatingError, setIsSimulatingError] = useState(
    getSimulateError()
  );

  // --------------------------------------------------
  // Filters
  // --------------------------------------------------

  const [selectedSentiment, setSelectedSentiment] = useState('All');
  const [selectedTopic, setSelectedTopic] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  // --------------------------------------------------
  // Pagination
  // --------------------------------------------------

  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  // --------------------------------------------------
  // Load dashboard data
  // --------------------------------------------------

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const [
        healthRes,
        summaryRes,
        trendsRes,
        historyRes,
        liveRes,
        topicsRes,
        postsRes,
      ] = await Promise.all([
        getHealth(),
        getSentimentSummary(),
        getSentimentTrends(),
        getSentimentHistory(30),
        getSentimentLive(24),
        getTopicSummary(),
        getPosts({ limit: 500, offset: 0 }),
      ]);

      setHealth(healthRes);

      setSummary(summaryRes);
      setTrends(trendsRes);

      setHistoricalTrends(historyRes);
      setLiveTrends(liveRes);

      setTopicSummary(topicsRes);
      setAllPosts(postsRes.posts || []);

      setLastUpdated(new Date());
    } catch (err) {
      console.error('SentiTrend load error:', err);

      setError(
        err.message ||
          'Failed to connect to SentiTrend streaming service.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // --------------------------------------------------
  // Calculate historical sentiment summary
  // --------------------------------------------------

  const historicalSummary = useMemo(() => {
    const dailyTrends = historicalTrends?.trends;

    if (!Array.isArray(dailyTrends)) {
      return null;
    }

    const totals = dailyTrends.reduce(
      (acc, day) => {
        acc.positive += Number(day.positive) || 0;
        acc.negative += Number(day.negative) || 0;
        acc.neutral += Number(day.neutral) || 0;

        return acc;
      },
      {
        positive: 0,
        negative: 0,
        neutral: 0,
      }
    );

    const totalPosts =
      totals.positive + totals.negative + totals.neutral;

    return {
      total_posts: totalPosts,
      positive: totals.positive,
      negative: totals.negative,
      neutral: totals.neutral,

      // The historical daily endpoint does not provide a compound
      // score, so retain the score from the existing summary endpoint.
      average_compound_score:
        Number(summary?.average_compound_score) || 0,
    };
  }, [historicalTrends, summary]);

  // --------------------------------------------------
  // Choose the data for the current tab
  // --------------------------------------------------

  const displayedSummary =
    activeTab === 'overview'
      ? historicalSummary
      : summary;

  const displayedTrends =
    activeTab === 'overview'
      ? historicalTrends
      : activeTab === 'sentiment'
        ? liveTrends
        : trends;

  // --------------------------------------------------
  // Derive available topics dynamically
  // --------------------------------------------------

  const dynamicTopics = useMemo(() => {
    const topicSet = new Set();

    if (topicSummary?.topics) {
      topicSummary.topics.forEach((topicItem) => {
        if (topicItem.topic) {
          topicSet.add(topicItem.topic.toLowerCase());
        }
      });
    }

    allPosts.forEach((post) => {
      if (post.topic) {
        topicSet.add(post.topic.toLowerCase());
      }
    });

    return Array.from(topicSet).sort();
  }, [topicSummary, allPosts]);

  // --------------------------------------------------
  // Filter posts
  // --------------------------------------------------

  const filteredPosts = useMemo(() => {
    return allPosts.filter((post) => {
      if (
        selectedSentiment !== 'All' &&
        post.sentiment?.toLowerCase() !==
          selectedSentiment.toLowerCase()
      ) {
        return false;
      }

      if (
        selectedTopic !== 'All' &&
        post.topic?.toLowerCase() !== selectedTopic.toLowerCase()
      ) {
        return false;
      }

      if (searchQuery.trim() !== '') {
        const query = searchQuery.toLowerCase();

        const matchesText = post.text
          ?.toLowerCase()
          .includes(query);

        const matchesTopic = post.topic
          ?.toLowerCase()
          .includes(query);

        return Boolean(matchesText || matchesTopic);
      }

      return true;
    });
  }, [
    allPosts,
    selectedSentiment,
    selectedTopic,
    searchQuery,
  ]);

  // --------------------------------------------------
  // Paginated posts
  // --------------------------------------------------

  const paginatedPosts = useMemo(() => {
    const start = (currentPage - 1) * pageSize;

    return filteredPosts.slice(start, start + pageSize);
  }, [filteredPosts, currentPage]);

  useEffect(() => {
    setTotalFiltered(filteredPosts.length);
  }, [filteredPosts]);

  // --------------------------------------------------
  // Filter handlers
  // --------------------------------------------------

  const handleSelectSentiment = (sentiment) => {
    setSelectedSentiment(sentiment);
    setCurrentPage(1);
  };

  const handleSelectTopic = (topic) => {
    setSelectedTopic(topic);
    setCurrentPage(1);
  };

  const handleSearchChange = (query) => {
    setSearchQuery(query);
    setCurrentPage(1);
  };

  const handleResetFilters = () => {
    setSelectedSentiment('All');
    setSelectedTopic('All');
    setSearchQuery('');
    setCurrentPage(1);
  };

  // --------------------------------------------------
  // Mock-mode toggle
  // --------------------------------------------------

  const handleToggleMock = () => {
    const nextMock = !isMock;

    setMockMode(nextMock);
    setIsMock(nextMock);

    loadData();
  };

  // --------------------------------------------------
  // Simulated-error toggle
  // --------------------------------------------------

  const handleToggleSimulateError = () => {
    const nextError = !isSimulatingError;

    setSimulateError(nextError);
    setIsSimulatingError(nextError);

    loadData();
  };

  // --------------------------------------------------
  // Tab title
  // --------------------------------------------------

  const getTabTitle = () => {
    switch (activeTab) {
      case 'feed':
        return 'Live Social Wire';

      case 'sentiment':
        return 'Sentiment Pulse';

      case 'topics':
        return 'Trending Channels';

      default:
        return 'Live Overview';
    }
  };

  // --------------------------------------------------
  // Render
  // --------------------------------------------------

  return (
    <div className="min-h-screen bg-[#F1EEFF] text-[#24213A] flex font-sans antialiased relative overflow-x-hidden">

      {/* Decorative background accents */}

      <div className="fixed top-0 right-0 w-[500px] h-[500px] bg-radial from-[#D4C9FF]/25 to-transparent rounded-full blur-3xl pointer-events-none -z-10" />

      <div className="fixed bottom-0 left-64 w-[400px] h-[400px] bg-radial from-[#12B8B0]/10 to-transparent rounded-full blur-3xl pointer-events-none -z-10" />

      <div className="fixed top-1/2 right-1/4 w-[350px] h-[350px] bg-radial from-[#FF5C69]/08 to-transparent rounded-full blur-3xl pointer-events-none -z-10" />

      {/* Sidebar */}

      <Sidebar
        activeTab={activeTab}
        onSelectTab={(tab) => setActiveTab(tab)}
        health={health}
        isMock={isMock}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      {/* Main content */}

      <div className="flex-1 flex flex-col min-w-0 lg:pl-64">

        {/* Header */}

        <TopBar
          activeTabTitle={getTabTitle()}
          isMock={isMock}
          onToggleMock={handleToggleMock}
          isSimulatingError={isSimulatingError}
          onToggleSimulateError={handleToggleSimulateError}
          onRefresh={loadData}
          loading={loading}
          lastUpdated={lastUpdated}
          onOpenSidebar={() => setIsSidebarOpen(true)}
        />

        {/* Dashboard body */}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">

          {/* Error banner */}

          {error && (
            <ErrorState
              error={error}
              onRetry={loadData}
            />
          )}

          {/* Overview greeting */}

          {activeTab === 'overview' && (
            <div className="pb-2">
              <span className="text-[11px] font-extrabold uppercase tracking-widest text-[#5B3CC4] block">
                Social Stream Monitoring
              </span>

              <p className="text-sm font-semibold text-[#6F6A85] mt-0.5">
                Here's what's happening across the social stream in real time.
              </p>
            </div>
          )}

          {/* Summary metrics */}

          {(activeTab === 'overview' ||
            activeTab === 'sentiment') && (
            <section aria-label="Summary KPIs">
              {loading && !displayedSummary ? (
                <MetricsSkeleton />
              ) : (
                <SummaryMetrics
                  summary={displayedSummary}
                />
              )}
            </section>
          )}

          {/* Sentiment chart and distribution */}

          {(activeTab === 'overview' ||
            activeTab === 'sentiment') && (
            <section
              aria-label="Sentiment Time Series and Distribution"
              className="grid grid-cols-1 lg:grid-cols-12 gap-6"
            >

              {/* Sentiment chart */}

              <div className="lg:col-span-7">
                {loading && !displayedTrends ? (
                  <PanelSkeleton
                    title="Measuring Sentiment Frequency Trajectory..."
                  />
                ) : (
                  <SentimentTrendChart
                    trendsData={displayedTrends}
                  />
                )}
              </div>

              {/* Sentiment distribution */}

              <div className="lg:col-span-5">
                {loading && !displayedSummary ? (
                  <PanelSkeleton
                    title="Calculating Polarity Proportions..."
                  />
                ) : (
                  <SentimentDistributionBars
                    summary={displayedSummary}
                  />
                )}
              </div>
            </section>
          )}

          {/* Topics and feed */}

          <section
            aria-label="Topics and Feed Breakdown"
            className="grid grid-cols-1 lg:grid-cols-12 gap-6"
          >

            {/* Trending topics */}

            {(activeTab === 'overview' ||
              activeTab === 'topics') && (
              <div
                className={
                  activeTab === 'topics'
                    ? 'lg:col-span-12'
                    : 'lg:col-span-5'
                }
              >
                {loading && !topicSummary ? (
                  <PanelSkeleton
                    title="Ranking Trending Channels..."
                  />
                ) : (
                  <TopicRankedList
                    topicsData={topicSummary}
                    onSelectTopic={(topic) => {
                      handleSelectTopic(topic);

                      if (activeTab === 'topics') {
                        setActiveTab('feed');
                      }
                    }}
                  />
                )}
              </div>
            )}

            {/* Live feed */}

            {(activeTab === 'overview' ||
              activeTab === 'feed') && (
              <div
                className={
                  activeTab === 'feed'
                    ? 'lg:col-span-12'
                    : 'lg:col-span-7'
                }
              >
                <div className="space-y-3">

                  <FilterBar
                    selectedSentiment={selectedSentiment}
                    onSelectSentiment={handleSelectSentiment}
                    selectedTopic={selectedTopic}
                    onSelectTopic={handleSelectTopic}
                    searchQuery={searchQuery}
                    onSearchChange={handleSearchChange}
                    topicsList={dynamicTopics}
                    onResetFilters={handleResetFilters}
                    totalFiltered={totalFiltered}
                  />

                  {loading && allPosts.length === 0 ? (
                    <FeedSkeleton />
                  ) : (
                    <>
                      <RecentPostsFeed
                        posts={paginatedPosts}
                        loading={loading}
                        totalFiltered={totalFiltered}
                      />

                      {totalFiltered > 0 && (
                        <Pagination
                          currentPage={currentPage}
                          pageSize={pageSize}
                          totalItems={totalFiltered}
                          onPageChange={setCurrentPage}
                        />
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </section>
        </main>

        {/* Footer */}

        <footer className="mt-auto border-t border-[#E3DCFC] bg-white/70 backdrop-blur-xs py-4 px-6 text-xs text-[#6F6A85]">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
            <div>
              <span className="font-extrabold text-[#5B3CC4]">
                SentiTrend
              </span>
              {' '}• Vibrant Social Pulse Intelligence
            </div>

            <div className="text-[11px] text-[#6F6A85] font-mono font-semibold">
              Pipeline: Bluesky → Kafka → Spark Streaming → VADER → HBase
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
