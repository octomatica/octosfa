import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(cleanup);

// CI runs with coverage on a shared runner: the first render of a route can take longer than the
// default 1 s of `findBy…`.
configure({ asyncUtilTimeout: 5000 });

// jsdom has no scrolling; the router restores the scroll position on navigation.
if (typeof window !== "undefined") window.scrollTo = () => {};

// jsdom has no 2D canvas and logs "Not implemented" for each try: the sign-in octopus then stays
// off, as in a browser without canvas. Its own tests give it a fake context.
if (typeof HTMLCanvasElement !== "undefined") HTMLCanvasElement.prototype.getContext = () => null;
