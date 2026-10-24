import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(cleanup);

// CI runs with coverage on a shared runner: the first render of a route can take longer than the
// default 1 s of `findBy…`. 5 s was not enough while the emulator jobs ran on the same machine
// (answers-report and photo-report, 2026-10-24); `testTimeout` (30 s) still bounds a test.
configure({ asyncUtilTimeout: 15_000 });

// jsdom has no scrolling; the router restores the scroll position on navigation.
if (typeof window !== "undefined") window.scrollTo = () => {};

// jsdom has no 2D canvas and logs "Not implemented" for each try: the sign-in octopus then stays
// off, as in a browser without canvas. Its own tests give it a fake context.
if (typeof HTMLCanvasElement !== "undefined") HTMLCanvasElement.prototype.getContext = () => null;
