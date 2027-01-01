const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const KIB = 1024;
const FUNCTION_LIMIT_MS = 60 * SECOND_MS;
const GRAPH_TIMEOUT_MS = 25 * SECOND_MS;
const SPARE_MS = 5 * SECOND_MS;

export const DELIVERY = {
	window: { prepareAheadMs: 10 * MINUTE_MS, giveUpAfterMs: 2 * HOUR_MS },
	run: {
		budgetMs: FUNCTION_LIMIT_MS - GRAPH_TIMEOUT_MS - SPARE_MS,
		leaseMs: 2 * MINUTE_MS,
		batch: 12,
	},
	retry: { delayMs: MINUTE_MS, attempts: 3, lookups: 3 },
	confirm: { giveUpAfterMs: 30 * MINUTE_MS },
	graph: {
		url: "https://graph.facebook.com/v27.0",
		timeoutMs: GRAPH_TIMEOUT_MS,
		recentPosts: 10,
		clockSkewMs: MINUTE_MS,
	},
	captionLimit: 2200,
	linkTimeoutMs: 8 * SECOND_MS,
} as const;

export const MEDIA = {
	imageBytes: 1024 * KIB,
	videoBytes: 3 * 1024 * KIB,
} as const;

export const DELIVERY_AUTHOR = "CRM";
