/**
 * The domain two hosts have in common, for a cookie both sides can see:
 * bills.example.com + bills-api.example.com → example.com.
 * Undefined when they are the same host (a host-only cookie already covers it) or share
 * nothing usable, e.g. localhost on different ports.
 */
export function sharedDomain(firstUrl: string, secondUrl: string): string | undefined {
  const firstHost = new URL(firstUrl).hostname;
  const secondHost = new URL(secondUrl).hostname;
  if (firstHost === secondHost) return undefined;
  const firstLabels = firstHost.split('.').reverse();
  const secondLabels = secondHost.split('.').reverse();
  const shared: string[] = [];
  while (shared.length < Math.min(firstLabels.length, secondLabels.length) && firstLabels[shared.length] === secondLabels[shared.length]) {
    shared.push(firstLabels[shared.length]);
  }
  // ponytail: "two labels" stands in for the public-suffix list; a co.uk-style suffix would
  // pass here and the browser would reject the cookie, same as today.
  return shared.length >= 2 ? shared.toReversed().join('.') : undefined;
}
