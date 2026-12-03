
import React, { useMemo, useState } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { Activity } from 'lucide-react';

export default function SentimentTrendChart({
  trendsData,
  mode = 'historical',
}) {
  const [activeRange, setActiveRange] = useState('7D');

  const isLive = mode === 'live';

  const rawTrends = Array.isArray(trendsData?.trends)
    ? trendsData.trends
    : [];

  // Accept the timestamp and count field names used by either API.
  const allData = useMemo(() => {
    return rawTrends
      .map((item) => {
        const timestamp =
          item.timestamp ??
          item.datetime ??
          item.collected_utc ??
          item.created_utc ??
          item.date ??
          item.time;

        if (!timestamp) return null;

        const parsedDate = new Date(timestamp);

        if (Number.isNaN(parsedDate.getTime())) return null;

        return {
          ...item,
          timestamp: parsedDate.getTime(),
          date: isLive
            ? parsedDate.toISOString()
            : parsedDate.toISOString().slice(0, 10),
          positive: Number(item.positive ?? item.Positive ?? 0),
          negative: Number(item.negative ?? item.Negative ?? 0),
          neutral: Number(item.neutral ?? item.Neutral ?? 0),
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.timestamp - b.timestamp);
  }, [rawTrends, isLive]);

  // Apply the selected time range.
  const data = useMemo(() => {
    if (allData.length === 0) return [];

    const latestTimestamp = Math.max(
      ...allData.map((item) => item.timestamp)
    );

    const rangeMilliseconds = {
      '24H': 24 * 60 * 60 * 1000,
      '7D': 7 * 24 * 60 * 60 * 1000,
      '30D': 30 * 24 * 60 * 60 * 1000,
    };

    const cutoff = latestTimestamp - rangeMilliseconds[activeRange];

    // Historical data uses calendar days, while live data uses elapsed time.
    if (!isLive) {
      const latestDate = new Date(latestTimestamp);
      latestDate.setUTCHours(0, 0, 0, 0);

      const startDate = new Date(latestDate);
      startDate.setUTCDate(
        startDate.getUTCDate() -
          ({
            '24H': 0,
            '7D': 6,
            '30D': 29,
          }[activeRange])
      );

      return allData.filter((item) => {
        const itemDate = new Date(item.timestamp);
        itemDate.setUTCHours(0, 0, 0, 0);

        return itemDate >= startDate && itemDate <= latestDate;
      });
    }

    return allData.filter(
      (item) =>
        item.timestamp >= cutoff &&
        item.timestamp <= latestTimestamp
    );
  }, [allData, activeRange, isLive]);

  const formatTime = (value) => {
    if (!value) return '';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return String(value);

    return isLive
      ? date.toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })
      : date.toLocaleDateString([], {
          month: '2-digit',
          day: '2-digit',
        });
  };

  const CustomTooltip = ({ active, payload, label }) => {
    if (!active || !payload?.length) return null;

    return (
      <div className="bg-white border border-[#E3DCFC] p-3 rounded-xl shadow-lg text-xs">
        <div className="font-extrabold text-[#24213A] pb-2 mb-2 border-b border-[#F1EEFF]">
          {isLive ? 'Time' : 'Date'}: {formatTime(label)}
        </div>

        {payload.map((entry) => (
          <div
            key={entry.dataKey}
            className="flex items-center justify-between gap-5 py-0.5"
          >
            <span className="flex items-center gap-2 font-semibold">
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: entry.color }}
              />
              {entry.name}
            </span>

            <span className="font-black font-mono">
              {Number(entry.value ?? 0).toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="bg-white border border-[#E3DCFC] rounded-2xl p-5 shadow-card hover:shadow-card-hover transition-all duration-200 flex flex-col h-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-4 border-b border-[#F1EEFF] gap-2 mb-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-[#5B3CC4]/10 text-[#5B3CC4]">
            <Activity className="w-4 h-4" />
          </div>

          <div>
            <div className="text-[10px] font-extrabold text-[#5B3CC4] uppercase tracking-widest">
              {isLive
                ? 'Live Temporal Trajectory'
                : 'Historical Temporal Trajectory'}
            </div>

            <h2 className="text-lg font-black text-[#24213A] tracking-tight">
              SENTIMENT PULSE
            </h2>
          </div>
        </div>

        {/* Time range buttons */}
        <div className="flex items-center space-x-1 bg-[#F1EEFF] p-1 rounded-xl border border-[#E3DCFC] self-start sm:self-auto text-xs">
          {['24H', '7D', '30D'].map((range) => (
            <button
              key={range}
              type="button"
              onClick={() => setActiveRange(range)}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                activeRange === range
                  ? 'bg-[#5B3CC4] text-white shadow-xs'
                  : 'text-[#6F6A85] hover:text-[#24213A]'
              }`}
            >
              {range}
            </button>
          ))}
        </div>
      </div>

      {/* Chart */}
      {data.length === 0 ? (
        <div className="flex-1 min-h-[300px] flex flex-col items-center justify-center text-center px-6">
          <Activity className="w-8 h-8 text-[#8B7BD1] mb-3" />

          <h3 className="text-sm font-extrabold text-[#24213A]">
            No {isLive ? 'live' : 'historical'} data available
          </h3>

          <p className="text-xs text-[#6F6A85] mt-2 max-w-sm">
            {isLive
              ? 'The live API has not returned any valid time buckets. Check whether your stream processor is writing processed records.'
              : 'The historical API has not returned daily sentiment records for this period.'}
          </p>
        </div>
      ) : (
        <div className="flex-1 w-full min-h-[300px]">
          <ResponsiveContainer width="100%" height={300}>
            <AreaChart
              data={data}
              margin={{ top: 10, right: 15, left: -20, bottom: 5 }}
            >
              <defs>
                <linearGradient
                  id="colorTurquoise"
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="5%" stopColor="#12B8B0" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="#12B8B0" stopOpacity={0} />
                </linearGradient>

                <linearGradient
                  id="colorCoral"
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="5%" stopColor="#FF5C69" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="#FF5C69" stopOpacity={0} />
                </linearGradient>

                <linearGradient
                  id="colorYellow"
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="5%" stopColor="#FFC857" stopOpacity={0.18} />
                  <stop offset="95%" stopColor="#FFC857" stopOpacity={0} />
                </linearGradient>
              </defs>

              <CartesianGrid
                stroke="#F1EEFF"
                strokeDasharray="3 3"
                vertical={false}
              />

              <XAxis
                dataKey={isLive ? 'timestamp' : 'date'}
                stroke="#6F6A85"
                fontSize={11}
                fontWeight={600}
                tickLine={false}
                axisLine={{ stroke: '#E3DCFC' }}
                tickFormatter={formatTime}
                type="category"
                interval="preserveStartEnd"
              />

              <YAxis
                stroke="#6F6A85"
                fontSize={11}
                fontWeight={600}
                tickLine={false}
                axisLine={{ stroke: '#E3DCFC' }}
                allowDecimals={false}
              />

              <Tooltip content={<CustomTooltip />} />

              <Legend
                verticalAlign="bottom"
                height={32}
                iconType="circle"
              />

              <Area
                type="monotone"
                dataKey="positive"
                name="Positive"
                stroke="#12B8B0"
                strokeWidth={3}
                fill="url(#colorTurquoise)"
                dot={false}
                activeDot={{ r: 5 }}
              />

              <Area
                type="monotone"
                dataKey="negative"
                name="Negative"
                stroke="#FF5C69"
                strokeWidth={3}
                fill="url(#colorCoral)"
                dot={false}
                activeDot={{ r: 5 }}
              />

              <Area
                type="monotone"
                dataKey="neutral"
                name="Neutral"
                stroke="#FFC857"
                strokeWidth={2.5}
                fill="url(#colorYellow)"
                dot={false}
                activeDot={{ r: 5 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
