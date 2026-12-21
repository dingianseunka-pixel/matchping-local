import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/watchlist.functions", () => ({ addWatch: vi.fn() }));
vi.mock("@/lib/bets.functions", () => ({ upsertBet: vi.fn() }));
vi.mock("@/lib/bet-crypto", () => ({ encryptSecret: vi.fn(async () => null) }));
vi.mock("@/lib/match-jump", () => ({
  jumpToBlueMatchCard: () => false,
  jumpToMatchList: () => false,
}));

import { FinishedBetsPanel } from "@/components/finished-bets-panel";
import type { Bet } from "@/components/watch-board";

const STORAGE_KEY = "finished-bets-hidden-test";

const item = (id: string, outcome: Bet["outcome"]) => ({
  bet: {
    id,
    watchlist_id: "w1",
    event_external_id: `e-${id}`,
    event_time: new Date(Date.now() - 7_200_000).toISOString(),
    home: `Hemma ${id}`,
    away: `Borta ${id}`,
    league: "Testligan",
    outcome,
    pick_side: "home",
    favorite_side: "home",
  } as unknown as Bet,
  watchName: `Bevakning ${id}`,
  watchExternalId: `x-${id}`,
});

function renderPanel(items: ReturnType<typeof item>[]) {
  return render(
    <FinishedBetsPanel
      items={items}
      watchedNames={new Set()}
      onClose={() => {}}
      storageKey={STORAGE_KEY}
    />,
  );
}

const headerCount = () => {
  const heading = screen.getByRole("heading", { name: /Avslutade med aktivt bett/i });
  return Number(heading.textContent?.match(/\((\d+)\)/)?.[1]);
};
const rowCount = () => screen.queryAllByRole("listitem").length;

describe("panelen Avslutade med aktivt bett", () => {
  beforeEach(() => window.localStorage.clear());

  it("visar samma siffra i rubriken som antalet rader", () => {
    renderPanel([item("a", "win"), item("b", "loss"), item("c", "pending")]);
    expect(headerCount()).toBe(3);
    expect(rowCount()).toBe(3);
  });

  it("håller räknaren i synk när ej avgjorda döljs", () => {
    renderPanel([item("a", "win"), item("b", "loss"), item("c", "pending")]);
    fireEvent.click(screen.getByLabelText("Dölj ej avgjorda"));
    expect(rowCount()).toBe(2);
    expect(headerCount()).toBe(rowCount());
  });

  it("räknar bort rader som redan dolts via localStorage", () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(["a"]));
    renderPanel([item("a", "win"), item("b", "loss")]);
    expect(headerCount()).toBe(1);
    expect(rowCount()).toBe(1);
  });

  it("rapporterar samma antal till gruppräknaren utanför panelen", () => {
    const counts: number[] = [];
    render(
      <FinishedBetsPanel
        items={[item("a", "win"), item("b", "pending")]}
        watchedNames={new Set()}
        onClose={() => {}}
        storageKey={STORAGE_KEY}
        onVisibleCountChange={(n) => counts.push(n)}
      />,
    );
    expect(counts.at(-1)).toBe(rowCount());
    expect(counts.at(-1)).toBe(headerCount());
  });

  it("visar rätt/fel-status per rad", () => {
    renderPanel([item("a", "win"), item("b", "loss"), item("c", "pending")]);
    const rows = screen.getAllByRole("listitem");
    expect(within(rows[0]).getByText(/Rätt/)).toBeTruthy();
    expect(within(rows[1]).getByText(/Fel/)).toBeTruthy();
    expect(within(rows[2]).getByText(/Ej avgjord/)).toBeTruthy();
  });
});
