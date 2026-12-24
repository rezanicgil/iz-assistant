// Both admin clients switch via full navigation so pending requests and live
// sockets are discarded before the other view opens.
export function trafficQuery() {
  return new URLSearchParams(location.search).get("traffic") === "tests"
    ? "&traffic=tests"
    : "";
}
