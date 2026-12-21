export type SearchResult = {
  entity_type: "team" | "player" | "league";
  external_id: string;
  name: string;
  display_subtitle: string;
  sport?: string;
  league?: string;
  country?: string;
  thumb_url?: string;
};

export type UpcomingEvent = {
  external_id: string;
  event_name: string;
  home: string;
  away: string;
  home_score: number | null;
  away_score: number | null;
  status?: string;
  league?: string;
  sport?: string;
  venue?: string;
  timestamp: string | null;
};