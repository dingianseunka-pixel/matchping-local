export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      bet_result: {
        Row: {
          away: string | null
          created_at: string
          enc: string | null
          event_external_id: string
          event_time: string | null
          favorite_side: string | null
          favorite_side_2: string | null
          favorite_side_3: string | null
          home: string | null
          id: string
          league: string | null
          note: string | null
          outcome: Database["public"]["Enums"]["bet_outcome"]
          outcome_enc: string | null
          payout: number | null
          pick_side: string | null
          pick_side_2: string | null
          pick_side_3: string | null
          settled: boolean
          stake: number | null
          updated_at: string
          user_id: string
          watchlist_id: string
        }
        ComputedFields: never
        Insert: {
          away?: string | null
          created_at?: string
          enc?: string | null
          event_external_id: string
          event_time?: string | null
          favorite_side?: string | null
          favorite_side_2?: string | null
          favorite_side_3?: string | null
          home?: string | null
          id?: string
          league?: string | null
          note?: string | null
          outcome?: Database["public"]["Enums"]["bet_outcome"]
          outcome_enc?: string | null
          payout?: number | null
          pick_side?: string | null
          pick_side_2?: string | null
          pick_side_3?: string | null
          settled?: boolean
          stake?: number | null
          updated_at?: string
          user_id: string
          watchlist_id: string
        }
        Update: {
          away?: string | null
          created_at?: string
          enc?: string | null
          event_external_id?: string
          event_time?: string | null
          favorite_side?: string | null
          favorite_side_2?: string | null
          favorite_side_3?: string | null
          home?: string | null
          id?: string
          league?: string | null
          note?: string | null
          outcome?: Database["public"]["Enums"]["bet_outcome"]
          outcome_enc?: string | null
          payout?: number | null
          pick_side?: string | null
          pick_side_2?: string | null
          pick_side_3?: string | null
          settled?: boolean
          stake?: number | null
          updated_at?: string
          user_id?: string
          watchlist_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bet_result_watchlist_id_fkey"
            columns: ["watchlist_id"]
            isOneToOne: false
            referencedRelation: "watchlist"
            referencedColumns: ["id"]
          },
        ]
      }
      calendar_feed: {
        Row: {
          created_at: string
          last_accessed_at: string | null
          token: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          last_accessed_at?: string | null
          token: string
          user_id: string
        }
        Update: {
          created_at?: string
          last_accessed_at?: string | null
          token?: string
          user_id?: string
        }
        Relationships: []
      }
      instagram_handle_cache: {
        Row: {
          cache_key: string
          checked_at: string
          enc: string | null
          handle: string | null
        }
        ComputedFields: never
        Insert: {
          cache_key: string
          checked_at?: string
          enc?: string | null
          handle?: string | null
        }
        Update: {
          cache_key?: string
          checked_at?: string
          enc?: string | null
          handle?: string | null
        }
        Relationships: []
      }
      match_event_cache: {
        Row: {
          created_at: string
          data_kind: string
          entity_id: string
          entity_type: string
          events: NonNullable<Json>
          expires_at: string
          fetched_at: string
          id: string
          provider: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data_kind: string
          entity_id: string
          entity_type: string
          events?: NonNullable<Json>
          expires_at?: string
          fetched_at?: string
          id?: string
          provider: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          data_kind?: string
          entity_id?: string
          entity_type?: string
          events?: NonNullable<Json>
          expires_at?: string
          fetched_at?: string
          id?: string
          provider?: string
          updated_at?: string
        }
        Relationships: []
      }
      notification_log: {
        Row: {
          event_external_id: string
          event_time: string | null
          id: string
          sent_at: string
          user_id: string
          watchlist_id: string
        }
        ComputedFields: never
        Insert: {
          event_external_id: string
          event_time?: string | null
          id?: string
          sent_at?: string
          user_id: string
          watchlist_id: string
        }
        Update: {
          event_external_id?: string
          event_time?: string | null
          id?: string
          sent_at?: string
          user_id?: string
          watchlist_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_log_watchlist_id_fkey"
            columns: ["watchlist_id"]
            isOneToOne: false
            referencedRelation: "watchlist"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          default_notify_hours_before: number
          default_notify_time_local: string
          display_name: string | null
          id: string
          timezone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          default_notify_hours_before?: number
          default_notify_time_local?: string
          display_name?: string | null
          id: string
          timezone?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          default_notify_hours_before?: number
          default_notify_time_local?: string
          display_name?: string | null
          id?: string
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      security_audit_log: {
        Row: {
          created_at: string
          details: NonNullable<Json>
          email: string | null
          entry_hash: string
          event_type: string
          id: string
          ip_address: string | null
          path: string | null
          prev_hash: string | null
          seq: number
          success: boolean
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          details?: NonNullable<Json>
          email?: string | null
          entry_hash?: string
          event_type: string
          id?: string
          ip_address?: string | null
          path?: string | null
          prev_hash?: string | null
          seq?: number
          success?: boolean
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          details?: NonNullable<Json>
          email?: string | null
          entry_hash?: string
          event_type?: string
          id?: string
          ip_address?: string | null
          path?: string | null
          prev_hash?: string | null
          seq?: number
          success?: boolean
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      site_gate: {
        Row: {
          created_at: string
          enc_salt: string
          id: number
          password_hash: string
          salt: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enc_salt?: string
          id?: number
          password_hash: string
          salt: string
        }
        Update: {
          created_at?: string
          enc_salt?: string
          id?: number
          password_hash?: string
          salt?: string
        }
        Relationships: []
      }
      sport_roster: {
        Row: {
          external_id: string
          first_seen_at: string
          id: string
          last_seen_at: string
          league: string | null
          name: string
          next_event_at: string | null
          next_event_name: string | null
          sport: string
          subtitle: string | null
          thumb_url: string | null
        }
        ComputedFields: never
        Insert: {
          external_id: string
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          league?: string | null
          name: string
          next_event_at?: string | null
          next_event_name?: string | null
          sport: string
          subtitle?: string | null
          thumb_url?: string | null
        }
        Update: {
          external_id?: string
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          league?: string | null
          name?: string
          next_event_at?: string | null
          next_event_name?: string | null
          sport?: string
          subtitle?: string | null
          thumb_url?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      watchlist: {
        Row: {
          bet_only: boolean
          calendar_alarm_minutes: number
          calendar_sync: boolean
          country: string | null
          created_at: string
          entity_type: string
          external_id: string
          id: string
          is_done: boolean
          league: string | null
          name: string
          notify_hours_before: number
          notify_on_new_match: boolean
          notify_time_local: string
          source_url: string | null
          sport: string | null
          thumb_url: string | null
          timezone: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          bet_only?: boolean
          calendar_alarm_minutes?: number
          calendar_sync?: boolean
          country?: string | null
          created_at?: string
          entity_type: string
          external_id: string
          id?: string
          is_done?: boolean
          league?: string | null
          name: string
          notify_hours_before?: number
          notify_on_new_match?: boolean
          notify_time_local?: string
          source_url?: string | null
          sport?: string | null
          thumb_url?: string | null
          timezone?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          bet_only?: boolean
          calendar_alarm_minutes?: number
          calendar_sync?: boolean
          country?: string | null
          created_at?: string
          entity_type?: string
          external_id?: string
          id?: string
          is_done?: boolean
          league?: string | null
          name?: string
          notify_hours_before?: number
          notify_on_new_match?: boolean
          notify_time_local?: string
          source_url?: string | null
          sport?: string | null
          thumb_url?: string | null
          timezone?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      web_push_deliveries: {
        Row: {
          claimed_at: string
          reminder_key: string
          sent_at: string | null
          subscription_id: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string
          reminder_key: string
          sent_at?: string | null
          subscription_id: string
        }
        Update: {
          claimed_at?: string
          reminder_key?: string
          sent_at?: string | null
          subscription_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "web_push_deliveries_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "web_push_subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      web_push_subscriptions: {
        Row: {
          created_at: string
          endpoint: string
          id: string
          subscription_enc: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          endpoint: string
          id?: string
          subscription_enc: string
          user_id: string
        }
        Update: {
          created_at?: string
          endpoint?: string
          id?: string
          subscription_enc?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      verify_audit_log: {
        Args: Record<PropertyKey, never>
        Returns: {
          broken_at: number
          ok: boolean
          total: number
        }[]
      }
      verify_cron_token: { Args: { token: string }; Returns: boolean }
    }
    Enums: {
      app_role: "admin" | "user"
      bet_outcome: "win" | "loss" | "void" | "pending"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user"],
      bet_outcome: ["win", "loss", "void", "pending"],
    },
  },
} as const
