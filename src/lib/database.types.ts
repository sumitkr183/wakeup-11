// Mirrors supabase/migrations. After changing the schema, regenerate with:
//   npx supabase gen types typescript --linked > src/lib/database.types.ts

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type TeamRole = 'admin' | 'member';
export type WakeMission = 'none' | 'dance' | 'sing' | 'shake' | 'squats' | 'math' | 'photo';
export type MissionLevel = 'easy' | 'normal' | 'hard';
/** How a member stopped the alarm. */
export type AwakeMethod = 'button' | 'dance' | 'sing' | 'shake' | 'squats' | 'math' | 'photo' | 'backup';

export type CricketMatchStatus = 'picking' | 'ready' | 'live' | 'break' | 'finished';
/** A team in a match. */
export type CricketTeamSide = 'A' | 'B';
/** `C`: the common player, who plays for both teams. */
export type CricketPlayerSide = CricketTeamSide | 'C';
export type CricketEventKind =
  | 'setup'
  | 'ball'
  | 'new_batter'
  | 'retire'
  | 'new_bowler'
  | 'swap_strike'
  | 'end_innings';

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: '13';
  };
  public: {
    Tables: {
      teams: {
        Row: {
          id: string;
          name: string;
          invite_code: string;
          timezone: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      profiles: {
        Row: {
          id: string;
          team_id: string;
          display_name: string;
          phone: string | null;
          role: TeamRole;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'profiles_team_id_fkey';
            columns: ['team_id'];
            isOneToOne: false;
            referencedRelation: 'teams';
            referencedColumns: ['id'];
          },
        ];
      };
      wakeups: {
        Row: {
          id: string;
          team_id: string;
          ring_at: string;
          message: string;
          created_by: string | null;
          created_at: string;
          cancelled_at: string | null;
          mission: WakeMission;
          mission_level: MissionLevel;
          /** `null`: the whole team. */
          target_user_ids: string[] | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      wakeup_responses: {
        Row: {
          wakeup_id: string;
          user_id: string;
          team_id: string;
          alarm_set_at: string | null;
          awake_at: string | null;
          push_count: number;
          last_push_at: string | null;
          awake_method: AwakeMethod | null;
          last_nudged_at: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      cricket_matches: {
        Row: {
          id: string;
          team_id: string;
          name: string;
          starts_at: string;
          overs: number;
          last_man_stands: boolean;
          status: CricketMatchStatus;
          first_pick_side: CricketTeamSide | null;
          toss_winner_side: CricketTeamSide | null;
          batting_first_side: CricketTeamSide | null;
          /** `null` once finished: a tie. */
          winner_side: CricketTeamSide | null;
          result_text: string | null;
          /** Saved with the result: `{ innings: [{ side, runs, wickets, balls }] }`. */
          summary: Json | null;
          /** Bumped by every scoring write and undo; listen to this row for live scores. */
          last_event_at: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      cricket_match_players: {
        Row: {
          match_id: string;
          /** A teammate's profile id, or a guest id (cricket_match_guests.id). */
          user_id: string;
          side: CricketPlayerSide;
          is_captain: boolean;
          is_umpire: boolean;
          /** Order in the draft; `null` for captains. */
          pick_no: number | null;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'cricket_match_players_match_id_fkey';
            columns: ['match_id'];
            isOneToOne: false;
            referencedRelation: 'cricket_matches';
            referencedColumns: ['id'];
          },
        ];
      };
      cricket_match_guests: {
        Row: {
          /** Used as the player's id everywhere a user id would be (rosters, events). */
          id: string;
          match_id: string;
          name: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'cricket_match_guests_match_id_fkey';
            columns: ['match_id'];
            isOneToOne: false;
            referencedRelation: 'cricket_matches';
            referencedColumns: ['id'];
          },
        ];
      };
      cricket_events: {
        Row: {
          id: number;
          match_id: string;
          innings: 1 | 2;
          seq: number;
          kind: CricketEventKind;
          payload: Json;
          created_by: string;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      create_team: {
        Args: { p_team_name: string; p_display_name: string; p_phone: string; p_timezone: string };
        Returns: string;
      };
      join_team: {
        Args: { p_invite_code: string; p_display_name: string; p_phone: string };
        Returns: string;
      };
      leave_team: {
        Args: never;
        Returns: undefined;
      };
      register_device: {
        Args: { p_installation_id: string; p_platform: string; p_push_token: string };
        Returns: undefined;
      };
      unregister_device: {
        Args: { p_installation_id: string };
        Returns: undefined;
      };
      schedule_wakeup: {
        Args: {
          p_ring_at: string;
          p_message: string;
          p_mission?: WakeMission;
          p_mission_level?: MissionLevel;
          /** Omit for the whole team. */
          p_user_ids?: string[];
        };
        Returns: string;
      };
      cancel_wakeup: {
        Args: { p_wakeup_id: string };
        Returns: undefined;
      };
      ring_again: {
        Args: { p_wakeup_id: string };
        Returns: number;
      };
      mark_alarm_set: {
        Args: { p_wakeup_ids: string[] };
        Returns: undefined;
      };
      mark_awake: {
        Args: { p_wakeup_id: string; p_method?: AwakeMethod; p_awake_at?: string };
        Returns: string;
      };
      my_pending_wakeups: {
        Args: never;
        Returns: {
          id: string;
          ring_at: string;
          message: string;
          alarm_set_at: string | null;
          mission: WakeMission;
          mission_level: MissionLevel;
        }[];
      };
      team_wakeups: {
        Args: never;
        Returns: {
          id: string;
          ring_at: string;
          message: string;
          member_count: number;
          alarm_set_count: number;
          awake_count: number;
          mission: WakeMission;
          mission_level: MissionLevel;
          /** The whole team (new joiners are added), not picked people. */
          everyone: boolean;
          /** Who it rings for, A–Z. */
          member_names: string[];
        }[];
      };
      wakeup_status: {
        Args: { p_wakeup_id: string };
        Returns: {
          user_id: string;
          display_name: string;
          alarm_set_at: string | null;
          awake_at: string | null;
          push_count: number;
          last_push_at: string | null;
          awake_method: AwakeMethod | null;
        }[];
      };
      nudge: {
        Args: { p_wakeup_id: string; p_user_id: string };
        Returns: undefined;
      };
      team_streaks: {
        Args: never;
        Returns: { user_id: string; streak: number }[];
      };
      my_wake_history: {
        Args: never;
        Returns: {
          wakeup_id: string;
          ring_at: string;
          awake_at: string | null;
          awake_method: AwakeMethod | null;
          mission: WakeMission;
          mission_level: MissionLevel;
        }[];
      };
      create_cricket_match: {
        Args: {
          p_name: string;
          p_starts_at: string;
          p_overs: number;
          p_last_man_stands: boolean;
          /** A teammate's id, or `null` when captain A is a guest (see `p_guest_captain_a`). */
          p_captain_a: string | null;
          p_captain_b: string | null;
          /** Players for this match only, who aren't on the app. */
          p_guest_names?: string[];
          /** 1-based position in `p_guest_names` of a guest captain. */
          p_guest_captain_a?: number | null;
          p_guest_captain_b?: number | null;
        };
        Returns: string;
      };
      cricket_add_guest: {
        Args: { p_match_id: string; p_name: string };
        Returns: string;
      };
      cricket_remove_guest: {
        Args: { p_match_id: string; p_guest_id: string };
        Returns: undefined;
      };
      cricket_delete_match: {
        Args: { p_match_id: string };
        Returns: undefined;
      };
      cricket_first_pick_toss: {
        Args: { p_match_id: string; p_call: 'heads' | 'tails' };
        Returns: { landed: 'heads' | 'tails'; first_pick_side: CricketTeamSide }[];
      };
      cricket_draft_pick: {
        Args: { p_match_id: string; p_user_id: string };
        Returns: number;
      };
      cricket_undo_pick: {
        Args: { p_match_id: string };
        Returns: undefined;
      };
      cricket_assign_leftover: {
        Args: { p_match_id: string; p_user_id: string; p_side: CricketPlayerSide };
        Returns: undefined;
      };
      cricket_appoint_umpires: {
        Args: { p_match_id: string; p_umpire_a: string; p_umpire_b: string };
        Returns: undefined;
      };
      cricket_match_toss: {
        Args: { p_match_id: string; p_call: 'heads' | 'tails' };
        Returns: { landed: 'heads' | 'tails'; winner_side: CricketTeamSide }[];
      };
      cricket_toss_choice: {
        Args: { p_match_id: string; p_choice: 'bat' | 'bowl' };
        Returns: undefined;
      };
      cricket_add_event: {
        Args: { p_match_id: string; p_innings: 1 | 2; p_seq: number; p_kind: CricketEventKind; p_payload: Json };
        Returns: number;
      };
      cricket_undo_event: {
        Args: { p_match_id: string; p_innings: 1 | 2; p_seq: number };
        Returns: undefined;
      };
      cricket_finish_match: {
        Args: { p_match_id: string; p_winner_side: CricketTeamSide | null; p_result_text: string; p_summary?: Json };
        Returns: undefined;
      };
    };
    Enums: {
      team_role: TeamRole;
      wake_mission: WakeMission;
      cricket_match_status: CricketMatchStatus;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type PublicSchema = Database['public'];

export type Tables<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Row'];
export type RpcReturns<T extends keyof PublicSchema['Functions']> =
  PublicSchema['Functions'][T]['Returns'];
