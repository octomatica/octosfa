import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(cleanup);

// jsdom has no scrolling; the router restores the scroll position on navigation.
if (typeof window !== "undefined") window.scrollTo = () => {};
