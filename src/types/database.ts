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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      ai_usage: {
        Row: {
          cache_creation_tokens: number
          cache_read_tokens: number
          completed_at: string | null
          created_at: string
          feature: Database["public"]["Enums"]["ai_feature"]
          id: string
          input_tokens: number
          model: string | null
          output_tokens: number
          trip_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cache_creation_tokens?: number
          cache_read_tokens?: number
          completed_at?: string | null
          created_at?: string
          feature: Database["public"]["Enums"]["ai_feature"]
          id?: string
          input_tokens?: number
          model?: string | null
          output_tokens?: number
          trip_id?: string | null
          user_id: string
        }
        Update: {
          cache_creation_tokens?: number
          cache_read_tokens?: number
          completed_at?: string | null
          created_at?: string
          feature?: Database["public"]["Enums"]["ai_feature"]
          id?: string
          input_tokens?: number
          model?: string | null
          output_tokens?: number
          trip_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      days: {
        Row: {
          city: string | null
          created_at: string
          date: string
          id: string
          timezone: string | null
          trip_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          created_at?: string
          date: string
          id?: string
          timezone?: string | null
          trip_id: string
          updated_at?: string
        }
        Update: {
          city?: string | null
          created_at?: string
          date?: string
          id?: string
          timezone?: string | null
          trip_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "days_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      fallbacks: {
        Row: {
          alternative: string
          condition: string | null
          created_at: string
          id: string
          item_id: string
          position: number
          trip_id: string
        }
        ComputedFields: never
        Insert: {
          alternative: string
          condition?: string | null
          created_at?: string
          id?: string
          item_id: string
          position?: number
          trip_id: string
        }
        Update: {
          alternative?: string
          condition?: string | null
          created_at?: string
          id?: string
          item_id?: string
          position?: number
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fallbacks_item_fk"
            columns: ["item_id", "trip_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id", "trip_id"]
          },
          {
            foreignKeyName: "fallbacks_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      item_places: {
        Row: {
          created_at: string
          id: string
          item_id: string
          lat: number | null
          lng: number | null
          location_fetched_at: string | null
          name: string
          place_id: string | null
          position: number
          provider: Database["public"]["Enums"]["map_provider"] | null
          trip_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          item_id: string
          lat?: number | null
          lng?: number | null
          location_fetched_at?: string | null
          name: string
          place_id?: string | null
          position?: number
          provider?: Database["public"]["Enums"]["map_provider"] | null
          trip_id: string
        }
        Update: {
          created_at?: string
          id?: string
          item_id?: string
          lat?: number | null
          lng?: number | null
          location_fetched_at?: string | null
          name?: string
          place_id?: string | null
          position?: number
          provider?: Database["public"]["Enums"]["map_provider"] | null
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "item_places_item_fk"
            columns: ["item_id", "trip_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id", "trip_id"]
          },
          {
            foreignKeyName: "item_places_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      items: {
        Row: {
          category: Database["public"]["Enums"]["item_category"]
          created_at: string
          day_id: string
          deleted_at: string | null
          description: string | null
          done_at: string | null
          end_time: string | null
          id: string
          position: number
          replaces_item_id: string | null
          skipped_at: string | null
          start_time: string | null
          time_slot: Database["public"]["Enums"]["time_slot"]
          title: string
          trip_id: string
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          category: Database["public"]["Enums"]["item_category"]
          created_at?: string
          day_id: string
          deleted_at?: string | null
          description?: string | null
          done_at?: string | null
          end_time?: string | null
          id?: string
          position?: number
          replaces_item_id?: string | null
          skipped_at?: string | null
          start_time?: string | null
          time_slot: Database["public"]["Enums"]["time_slot"]
          title: string
          trip_id: string
          updated_at?: string
          url?: string | null
        }
        Update: {
          category?: Database["public"]["Enums"]["item_category"]
          created_at?: string
          day_id?: string
          deleted_at?: string | null
          description?: string | null
          done_at?: string | null
          end_time?: string | null
          id?: string
          position?: number
          replaces_item_id?: string | null
          skipped_at?: string | null
          start_time?: string | null
          time_slot?: Database["public"]["Enums"]["time_slot"]
          title?: string
          trip_id?: string
          updated_at?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "items_day_fk"
            columns: ["day_id", "trip_id"]
            isOneToOne: false
            referencedRelation: "days"
            referencedColumns: ["id", "trip_id"]
          },
          {
            foreignKeyName: "items_replaces_item_fk"
            columns: ["replaces_item_id", "trip_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id", "trip_id"]
          },
          {
            foreignKeyName: "items_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string | null
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      stays: {
        Row: {
          address: string | null
          check_in: string
          check_out: string
          confirmation_code: string | null
          created_at: string
          deleted_at: string | null
          id: string
          lat: number | null
          lng: number | null
          location_fetched_at: string | null
          name: string
          note: string | null
          place_id: string | null
          provider: Database["public"]["Enums"]["map_provider"] | null
          status: Database["public"]["Enums"]["stay_status"]
          trip_id: string
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          check_in: string
          check_out: string
          confirmation_code?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          lat?: number | null
          lng?: number | null
          location_fetched_at?: string | null
          name: string
          note?: string | null
          place_id?: string | null
          provider?: Database["public"]["Enums"]["map_provider"] | null
          status?: Database["public"]["Enums"]["stay_status"]
          trip_id: string
          updated_at?: string
          url?: string | null
        }
        Update: {
          address?: string | null
          check_in?: string
          check_out?: string
          confirmation_code?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          lat?: number | null
          lng?: number | null
          location_fetched_at?: string | null
          name?: string
          note?: string | null
          place_id?: string | null
          provider?: Database["public"]["Enums"]["map_provider"] | null
          status?: Database["public"]["Enums"]["stay_status"]
          trip_id?: string
          updated_at?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stays_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      traveler_constraints: {
        Row: {
          content: string
          created_at: string
          deleted_at: string | null
          id: string
          kind: Database["public"]["Enums"]["traveler_constraint_kind"]
          subject: string | null
          trip_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind: Database["public"]["Enums"]["traveler_constraint_kind"]
          subject?: string | null
          trip_id: string
          updated_at?: string
        }
        Update: {
          content?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["traveler_constraint_kind"]
          subject?: string | null
          trip_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "traveler_constraints_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_adjustments: {
        Row: {
          created_at: string
          created_by: string | null
          created_item_ids: string[]
          id: string
          previous_items: NonNullable<Json>
          trip_id: string
          undone_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          created_item_ids?: string[]
          id?: string
          previous_items?: NonNullable<Json>
          trip_id: string
          undone_at?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          created_item_ids?: string[]
          id?: string
          previous_items?: NonNullable<Json>
          trip_id?: string
          undone_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "trip_adjustments_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_imports: {
        Row: {
          created_at: string
          created_by: string | null
          created_constraint_ids: string[]
          created_day_ids: string[]
          created_fallback_ids: string[]
          created_item_ids: string[]
          created_note_ids: string[]
          created_stay_ids: string[]
          id: string
          mode: Database["public"]["Enums"]["trip_import_mode"]
          previous_cities: NonNullable<Json>
          replaced_constraint_ids: string[]
          replaced_item_ids: string[]
          replaced_note_ids: string[]
          replaced_stay_ids: string[]
          trip_id: string
          undone_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          created_constraint_ids?: string[]
          created_day_ids?: string[]
          created_fallback_ids?: string[]
          created_item_ids?: string[]
          created_note_ids?: string[]
          created_stay_ids?: string[]
          id?: string
          mode: Database["public"]["Enums"]["trip_import_mode"]
          previous_cities?: NonNullable<Json>
          replaced_constraint_ids?: string[]
          replaced_item_ids?: string[]
          replaced_note_ids?: string[]
          replaced_stay_ids?: string[]
          trip_id: string
          undone_at?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          created_constraint_ids?: string[]
          created_day_ids?: string[]
          created_fallback_ids?: string[]
          created_item_ids?: string[]
          created_note_ids?: string[]
          created_stay_ids?: string[]
          id?: string
          mode?: Database["public"]["Enums"]["trip_import_mode"]
          previous_cities?: NonNullable<Json>
          replaced_constraint_ids?: string[]
          replaced_item_ids?: string[]
          replaced_note_ids?: string[]
          replaced_stay_ids?: string[]
          trip_id?: string
          undone_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "trip_imports_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_invites: {
        Row: {
          token: string
          trip_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          token?: string
          trip_id: string
          updated_at?: string
        }
        Update: {
          token?: string
          trip_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "trip_invites_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: true
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_members: {
        Row: {
          created_at: string
          role: Database["public"]["Enums"]["trip_role"]
          trip_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          role?: Database["public"]["Enums"]["trip_role"]
          trip_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          role?: Database["public"]["Enums"]["trip_role"]
          trip_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trip_members_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_notes: {
        Row: {
          content: string | null
          created_at: string
          deleted_at: string | null
          id: string
          position: number
          topic: string
          trip_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          content?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          position?: number
          topic: string
          trip_id: string
          updated_at?: string
        }
        Update: {
          content?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          position?: number
          topic?: string
          trip_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "trip_notes_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      trips: {
        Row: {
          created_at: string
          created_by: string
          default_timezone: string
          deleted_at: string | null
          end_date: string
          id: string
          name: string
          start_date: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          default_timezone?: string
          deleted_at?: string | null
          end_date: string
          id?: string
          name: string
          start_date: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          default_timezone?: string
          deleted_at?: string | null
          end_date?: string
          id?: string
          name?: string
          start_date?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      ai_usage_today: { Args: Record<PropertyKey, never>; Returns: number }
      apply_trip_adjustment: {
        Args: { p_plan: Json; p_trip_id: string }
        Returns: string
      }
      can_access_trip: { Args: { p_trip_id: string }; Returns: boolean }
      complete_ai_usage: {
        Args: {
          p_cache_creation_tokens?: number
          p_cache_read_tokens?: number
          p_input_tokens: number
          p_model: string
          p_output_tokens: number
          p_usage_id: string
        }
        Returns: undefined
      }
      create_trip: {
        Args: {
          p_end_date: string
          p_name: string
          p_start_date: string
          p_timezone: string
        }
        Returns: string
      }
      delete_day: { Args: { p_day_id: string }; Returns: undefined }
      ensure_trip_owner: { Args: { p_trip_id: string }; Returns: undefined }
      get_trip_invite: {
        Args: { p_token: string }
        Returns: {
          end_date: string
          member_count: number
          name: string
          owner_avatar_url: string
          owner_name: string
          start_date: string
          status: string
          trip_id: string
        }[]
      }
      import_trip: {
        Args: {
          p_mode?: Database["public"]["Enums"]["trip_import_mode"]
          p_name?: string
          p_payload: Json
          p_timezone?: string
          p_trip_id?: string
        }
        Returns: {
          import_id: string
          trip_id: string
        }[]
      }
      insert_day_after: { Args: { p_day_id: string }; Returns: string }
      is_trip_member: { Args: { p_trip_id: string }; Returns: boolean }
      is_trip_owner: { Args: { p_trip_id: string }; Returns: boolean }
      join_trip: {
        Args: { p_display_name?: string; p_token: string }
        Returns: string
      }
      leave_trip: { Args: { p_trip_id: string }; Returns: undefined }
      purge_deleted_rows: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      release_ai_usage: { Args: { p_usage_id: string }; Returns: undefined }
      remove_trip_member: {
        Args: { p_reset_invite?: boolean; p_trip_id: string; p_user_id: string }
        Returns: undefined
      }
      reorder_items: {
        Args: {
          p_day_id: string
          p_item_ids: string[]
          p_time_slot: Database["public"]["Enums"]["time_slot"]
        }
        Returns: undefined
      }
      reorder_trip_notes: {
        Args: { p_note_ids: string[]; p_trip_id: string }
        Returns: undefined
      }
      reserve_ai_usage: {
        Args: {
          p_daily_limit: number
          p_feature: Database["public"]["Enums"]["ai_feature"]
          p_trip_id: string
        }
        Returns: {
          remaining: number
          usage_id: string
        }[]
      }
      reset_trip_invite: { Args: { p_trip_id: string }; Returns: string }
      save_item: {
        Args: {
          p_category: Database["public"]["Enums"]["item_category"]
          p_day_id: string
          p_description?: string
          p_end_time?: string
          p_fallbacks?: Json
          p_item_id?: string
          p_places?: Json
          p_start_time?: string
          p_time_slot: Database["public"]["Enums"]["time_slot"]
          p_title: string
          p_url?: string
        }
        Returns: string
      }
      set_trip_dates: {
        Args: { p_end_date: string; p_start_date: string; p_trip_id: string }
        Returns: undefined
      }
      shares_trip_with: { Args: { p_user_id: string }; Returns: boolean }
      shift_trip: {
        Args: { p_start_date: string; p_trip_id: string }
        Returns: undefined
      }
      undo_import: { Args: { p_import_id: string }; Returns: undefined }
      undo_trip_adjustment: {
        Args: { p_adjustment_id: string }
        Returns: undefined
      }
    }
    Enums: {
      ai_feature: "import" | "adjustment"
      item_category:
        | "sightseeing"
        | "meal"
        | "transport"
        | "lodging"
        | "shopping"
        | "reminder"
      map_provider: "google"
      stay_status: "candidate" | "booked" | "paid"
      time_slot:
        | "all_day"
        | "early_morning"
        | "morning"
        | "noon"
        | "afternoon"
        | "evening"
        | "night"
      traveler_constraint_kind:
        | "diet"
        | "stamina"
        | "mobility"
        | "preference"
        | "other"
      trip_import_mode: "append" | "overwrite"
      trip_role: "owner" | "member"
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
      ai_feature: ["import", "adjustment"],
      item_category: [
        "sightseeing",
        "meal",
        "transport",
        "lodging",
        "shopping",
        "reminder",
      ],
      map_provider: ["google"],
      stay_status: ["candidate", "booked", "paid"],
      time_slot: [
        "all_day",
        "early_morning",
        "morning",
        "noon",
        "afternoon",
        "evening",
        "night",
      ],
      traveler_constraint_kind: [
        "diet",
        "stamina",
        "mobility",
        "preference",
        "other",
      ],
      trip_import_mode: ["append", "overwrite"],
      trip_role: ["owner", "member"],
    },
  },
} as const
