const DELIVERY_FILE_TOKEN = /(\/publications\/files\/)[^/?#]+/;

export function loggablePath(url: string): string {
	return url.replace(DELIVERY_FILE_TOKEN, "$1[redacted]");
}
