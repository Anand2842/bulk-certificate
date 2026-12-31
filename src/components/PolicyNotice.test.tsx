import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PolicyNotice } from "./PolicyNotice";

const notice = { text: "Our Terms change on 1 March 2027.", path: "/terms" as const, showUntil: "2027-03-31" };

describe("PolicyNotice", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("shows the change and a link to it until the last day ends in India", () => {
    vi.useFakeTimers({ now: new Date("2027-03-31T23:00:00+05:30") });
    render(<PolicyNotice notice={notice} />);
    expect(screen.getByRole("status")).toHaveTextContent("Our Terms change on 1 March 2027.");
    expect(screen.getByRole("link")).toHaveAttribute("href", "/terms");
  });

  it("shows nothing after that day, or when there is no change", () => {
    vi.useFakeTimers({ now: new Date("2027-04-01T00:01:00+05:30") });
    expect(render(<PolicyNotice notice={notice} />).container).toBeEmptyDOMElement();
    expect(render(<PolicyNotice notice={null} />).container).toBeEmptyDOMElement();
  });
});
