'use strict';

function combineTokenUsage(reports) {
  const days = new Map();
  let dailyProfiles = 0;
  let lifetimeProfiles = 0;
  let lifetime = 0;
  const sources = new Set();
  for (const report of reports) {
    if (!report) continue;
    if (report.hasDaily) {
      dailyProfiles++;
      sources.add(report.source);
      for (const { day, tokens } of report.buckets) {
        days.set(day, (days.get(day) || 0) + tokens);
      }
    }
    if (Number.isSafeInteger(report.lifetime) && report.lifetime >= 0) {
      lifetime += report.lifetime;
      lifetimeProfiles++;
      sources.add(report.source);
    }
  }
  if (!dailyProfiles && !lifetimeProfiles) return null;
  return {
    source: sources.size > 1 ? 'mixed' : [...sources][0],
    hasDaily: dailyProfiles > 0,
    dailyProfiles,
    lifetimeProfiles,
    lifetime: lifetimeProfiles ? lifetime : null,
    buckets: [...days].map(([day, tokens]) => ({ day, tokens }))
  };
}

if (typeof module !== 'undefined') module.exports = { combineTokenUsage };
