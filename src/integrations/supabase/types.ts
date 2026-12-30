import type { PrintDeskFunctions } from "@/lib/print-types"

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
      certificate_batch_designs: {
        Row: {
          batch_id: string
          render_config: Json
          template_id: string
          verification_fields: string[]
        }
        Insert: {
          batch_id: string
          render_config: Json
          template_id: string
          verification_fields?: string[]
        }
        Update: {
          batch_id?: string
          render_config?: Json
          template_id?: string
          verification_fields?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "certificate_batch_designs_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "certificate_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificate_batch_designs_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "templates"
            referencedColumns: ["id"]
          },
        ]
      }
      certificate_batches: {
        Row: {
          attempts: number
          available_at: string
          created_at: string
          created_by: string
          csv_file_url: string | null
          failed_count: number
          finished_at: string | null
          generated_count: number
          generation_request_id: string | null
          id: string
          last_error: string | null
          lease_token: string | null
          lease_until: string | null
          name: string
          organization_id: string
          recipient_rows: Json
          render_config: Json | null
          status: string
          template_id: string
          total_count: number
          updated_at: string
          verification_fields: string[]
        }
        Insert: {
          attempts?: number
          available_at?: string
          created_at?: string
          created_by: string
          csv_file_url?: string | null
          failed_count?: number
          finished_at?: string | null
          generated_count?: number
          generation_request_id?: string | null
          id?: string
          last_error?: string | null
          lease_token?: string | null
          lease_until?: string | null
          name: string
          organization_id: string
          recipient_rows?: Json
          render_config?: Json | null
          status?: string
          template_id: string
          total_count?: number
          updated_at?: string
          verification_fields?: string[]
        }
        Update: {
          attempts?: number
          available_at?: string
          created_at?: string
          created_by?: string
          csv_file_url?: string | null
          failed_count?: number
          finished_at?: string | null
          generated_count?: number
          generation_request_id?: string | null
          id?: string
          last_error?: string | null
          lease_token?: string | null
          lease_until?: string | null
          name?: string
          organization_id?: string
          recipient_rows?: Json
          render_config?: Json | null
          status?: string
          template_id?: string
          total_count?: number
          updated_at?: string
          verification_fields?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "certificate_batches_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificate_batches_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "templates"
            referencedColumns: ["id"]
          },
        ]
      }
      certificate_lifecycle_events: {
        Row: {
          action: string
          actor_id: string | null
          batch_id: string | null
          certificate_id: string
          id: string
          occurred_at: string
          organization_id: string
          previous_status: string
          reason: string
          replacement_certificate_id: string | null
          replacement_serial: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          batch_id?: string | null
          certificate_id: string
          id?: string
          occurred_at?: string
          organization_id: string
          previous_status: string
          reason: string
          replacement_certificate_id?: string | null
          replacement_serial?: string | null
        }
        Update: Partial<Database["public"]["Tables"]["certificate_lifecycle_events"]["Insert"]>
        Relationships: [
          {
            foreignKeyName: "certificate_lifecycle_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lifecycle_certificate_fkey"
            columns: ["certificate_id"]
            isOneToOne: false
            referencedRelation: "certificates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lifecycle_replacement_fkey"
            columns: ["replacement_certificate_id"]
            isOneToOne: false
            referencedRelation: "certificates"
            referencedColumns: ["id"]
          },
        ]
      }
      certificate_emails: {
        Row: {
          batch_id: string | null
          certificate_id: string
          created_at: string
          detail: string | null
          email: string
          id: string
          organization_id: string
          status: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: [
          {
            foreignKeyName: "certificate_emails_certificate_id_fkey"
            columns: ["certificate_id"]
            isOneToOne: false
            referencedRelation: "certificates"
            referencedColumns: ["id"]
          },
        ]
      }
      certificate_whatsapp: {
        Row: {
          batch_id: string | null
          certificate_id: string
          created_at: string
          detail: string | null
          id: string
          organization_id: string
          phone: string
          status: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: [
          {
            foreignKeyName: "certificate_whatsapp_certificate_id_fkey"
            columns: ["certificate_id"]
            isOneToOne: false
            referencedRelation: "certificates"
            referencedColumns: ["id"]
          },
        ]
      }
      certificate_verifications: {
        Row: {
          certificate_id: string | null
          event_type: string
          id: string
          ip_address: string | null
          outcome: string | null
          print_issuance_id: string | null
          user_agent: string | null
          verified_at: string
        }
        Insert: {
          certificate_id?: string | null
          event_type?: string
          id?: string
          ip_address?: string | null
          outcome?: string | null
          print_issuance_id?: string | null
          user_agent?: string | null
          verified_at?: string
        }
        Update: {
          certificate_id?: string | null
          event_type?: string
          id?: string
          ip_address?: string | null
          outcome?: string | null
          print_issuance_id?: string | null
          user_agent?: string | null
          verified_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "certificate_verifications_certificate_id_fkey"
            columns: ["certificate_id"]
            isOneToOne: false
            referencedRelation: "certificates"
            referencedColumns: ["id"]
          },
        ]
      }
      certificates: {
        Row: {
          batch_id: string | null
          created_at: string
          id: string
          issued_at: string
          organization_id: string
          pdf_url: string | null
          qr_code_url: string | null
          recipient_data: Json
          recipient_email: string | null
          recipient_phone: string | null
          recipient_name: string
          recipient_token: string
          revoked_at: string | null
          serial_number: string
          status: string
          template_id: string
          updated_at: string
          valid_until: string | null
          verification_fields: string[] | null
          verification_token: string
        }
        Insert: {
          batch_id?: string | null
          created_at?: string
          id?: string
          issued_at?: string
          organization_id: string
          pdf_url?: string | null
          qr_code_url?: string | null
          recipient_data?: Json
          recipient_email?: string | null
          recipient_phone?: string | null
          recipient_name: string
          recipient_token?: string
          revoked_at?: string | null
          serial_number: string
          status?: string
          template_id: string
          updated_at?: string
          valid_until?: string | null
          verification_fields?: string[] | null
          verification_token?: string
        }
        Update: {
          batch_id?: string | null
          created_at?: string
          id?: string
          issued_at?: string
          organization_id?: string
          pdf_url?: string | null
          qr_code_url?: string | null
          recipient_data?: Json
          recipient_email?: string | null
          recipient_phone?: string | null
          recipient_name?: string
          recipient_token?: string
          revoked_at?: string | null
          serial_number?: string
          status?: string
          template_id?: string
          updated_at?: string
          valid_until?: string | null
          verification_fields?: string[] | null
          verification_token?: string
        }
        Relationships: [
          {
            foreignKeyName: "certificates_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "certificate_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificates_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "templates"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_members: {
        Row: {
          created_at: string
          id: string
          organization_id: string
          role: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          organization_id: string
          role?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          organization_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          brand_accent_color: string | null
          brand_primary_color: string | null
          created_at: string
          id: string
          logo_url: string | null
          name: string
          owner_id: string
          slug: string
          updated_at: string
          verification_cta_label: string | null
          verification_cta_url: string | null
          verification_description: string | null
        }
        Insert: {
          brand_accent_color?: string | null
          brand_primary_color?: string | null
          created_at?: string
          id?: string
          logo_url?: string | null
          name: string
          owner_id: string
          slug: string
          updated_at?: string
          verification_cta_label?: string | null
          verification_cta_url?: string | null
          verification_description?: string | null
        }
        Update: {
          brand_accent_color?: string | null
          brand_primary_color?: string | null
          created_at?: string
          id?: string
          logo_url?: string | null
          name?: string
          owner_id?: string
          slug?: string
          updated_at?: string
          verification_cta_label?: string | null
          verification_cta_url?: string | null
          verification_description?: string | null
        }
        Relationships: []
      }
      template_fields: {
        Row: {
          created_at: string
          field_key: string
          fit_mode: string
          font_color: string
          font_family: string
          font_size: number
          font_weight: string
          id: string
          label: string
          max_lines: number
          max_width: number | null
          min_font_size: number
          sort_order: number
          template_id: string
          text_align: string
          vertical_align: string
          x_position: number
          y_position: number
        }
        Insert: {
          created_at?: string
          field_key: string
          fit_mode?: string
          font_color?: string
          font_family?: string
          font_size?: number
          font_weight?: string
          id?: string
          label: string
          max_lines?: number
          max_width?: number | null
          min_font_size?: number
          sort_order?: number
          template_id: string
          text_align?: string
          vertical_align?: string
          x_position?: number
          y_position?: number
        }
        Update: {
          created_at?: string
          field_key?: string
          fit_mode?: string
          font_color?: string
          font_family?: string
          font_size?: number
          font_weight?: string
          id?: string
          label?: string
          max_lines?: number
          max_width?: number | null
          min_font_size?: number
          sort_order?: number
          template_id?: string
          text_align?: string
          vertical_align?: string
          x_position?: number
          y_position?: number
        }
        Relationships: [
          {
            foreignKeyName: "template_fields_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "templates"
            referencedColumns: ["id"]
          },
        ]
      }
      templates: {
        Row: {
          background_url: string | null
          cert_id_x: number
          cert_id_y: number
          created_at: string
          created_by: string
          height_px: number
          id: string
          logo_height: number
          logo_url: string | null
          logo_width: number
          logo_x: number
          logo_y: number
          name: string
          org_name_x: number
          org_name_y: number
          organization_id: string
          qr_code_x: number
          qr_code_y: number
          qr_size: number
          seal_height: number
          seal_url: string | null
          seal_width: number
          seal_x: number
          seal_y: number
          show_certificate_id: boolean
          show_org_name: boolean
          show_qr_code: boolean
          signature_height: number
          signature_url: string | null
          signature_width: number
          signature_x: number
          signature_y: number
          updated_at: string
          verification_fields: string[]
          width_px: number
        }
        Insert: {
          background_url?: string | null
          cert_id_x?: number
          cert_id_y?: number
          created_at?: string
          created_by: string
          height_px?: number
          id?: string
          logo_height?: number
          logo_url?: string | null
          logo_width?: number
          logo_x?: number
          logo_y?: number
          name: string
          org_name_x?: number
          org_name_y?: number
          organization_id: string
          qr_code_x?: number
          qr_code_y?: number
          qr_size?: number
          seal_height?: number
          seal_url?: string | null
          seal_width?: number
          seal_x?: number
          seal_y?: number
          show_certificate_id?: boolean
          show_org_name?: boolean
          show_qr_code?: boolean
          signature_height?: number
          signature_url?: string | null
          signature_width?: number
          signature_x?: number
          signature_y?: number
          updated_at?: string
          verification_fields?: string[]
          width_px?: number
        }
        Update: {
          background_url?: string | null
          cert_id_x?: number
          cert_id_y?: number
          created_at?: string
          created_by?: string
          height_px?: number
          id?: string
          logo_height?: number
          logo_url?: string | null
          logo_width?: number
          logo_x?: number
          logo_y?: number
          name?: string
          org_name_x?: number
          org_name_y?: number
          organization_id?: string
          qr_code_x?: number
          qr_code_y?: number
          qr_size?: number
          seal_height?: number
          seal_url?: string | null
          seal_width?: number
          seal_x?: number
          seal_y?: number
          show_certificate_id?: boolean
          show_org_name?: boolean
          show_qr_code?: boolean
          signature_height?: number
          signature_url?: string | null
          signature_width?: number
          signature_x?: number
          signature_y?: number
          updated_at?: string
          verification_fields?: string[]
          width_px?: number
        }
        Relationships: [
          {
            foreignKeyName: "templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: PrintDeskFunctions<Json> & {
      get_certificate_usage: {
        Args: { _organization_id?: string; _issuer?: string }
        Returns: Json
      }
      get_recipient_certificate: {
        Args: { _token: string }
        Returns: Json
      }
      log_recipient_event: {
        Args: { _token: string; _event: string }
        Returns: undefined
      }
      get_engagement: {
        Args: { _kind: string; _id: string }
        Returns: Json
      }
      get_batch_email_status: {
        Args: { _batch_id: string }
        Returns: Json
      }
      get_batch_whatsapp_status: {
        Args: { _batch_id: string }
        Returns: Json
      }
      list_my_credit_orders: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      am_i_support: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      support_search: {
        Args: { _query: string }
        Returns: { organization_id: string; name: string; owner_email: string | null; matched: string; created_at: string }[]
      }
      support_organization: {
        Args: { _organization_id: string }
        Returns: Json
      }
      support_certificate: {
        Args: { _code: string }
        Returns: Json
      }
      support_adjust: {
        Args: { _organization_id: string; _kind: string; _change: number; _reason: string; _request_id: string }
        Returns: undefined
      }
      support_set_plan: {
        Args: { _organization_id: string; _plan: string | null; _reason: string; _request_id: string }
        Returns: undefined
      }
      has_growth_plan: {
        Args: { _organization_id: string }
        Returns: boolean
      }
      get_monthly_report: {
        Args: { _organization_id: string; _month: string }
        Returns: Json
      }
      support_close_account: {
        Args: { _organization_id: string; _reason: string; _request_id: string }
        Returns: undefined
      }
      support_review_queue: {
        Args: Record<PropertyKey, never>
        Returns: { organization_id: string; name: string; owner_email: string; status: string; review_reason: string | null; used: number; started_at: string }[]
      }
      support_set_review: {
        Args: { _organization_id: string; _status: string; _reason: string }
        Returns: undefined
      }
      support_manage_certificate: {
        Args: { _certificate_id: string; _action: string; _reason: string; _request_id: string; _recipient_name?: string }
        Returns: string
      }
      support_set_phone_check: {
        Args: { _on: boolean; _reason: string }
        Returns: undefined
      }
      support_scoreboard: {
        Args: { _days: number }
        Returns: Json
      }
      log_certificate_verification: {
        Args: { _token: string; _user_agent: string }
        Returns: undefined
      }
      log_certificate_verification_cta: {
        Args: { _token: string }
        Returns: undefined
      }
      get_certificate_verification_page: {
        Args: { _token: string }
        Returns: {
          brand_accent_color: string | null
          brand_primary_color: string | null
          id: string
          issued_at: string
          org_logo_url: string | null
          org_name: string
          organization_id: string
          recipient_data: Json
          recipient_name: string
          serial_number: string
          status: string
          verification_cta_label: string | null
          verification_cta_url: string | null
          show_qertiva: boolean
          verification_description: string | null
          verification_fields: string[]
          valid_until: string | null
        }[]
      }
      certificate_credit_balance: {
        Args: { _organization_id: string }
        Returns: number
      }
      claim_certificate_generation: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      claim_certificate_generation_v2: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      fail_certificate_generation: {
        Args: {
          _job_id: string
          _lease_token: string
          _reason: string
          _retry: boolean
          _generated: number
          _failed: number
        }
        Returns: boolean
      }
      finish_certificate_generation: {
        Args: {
          _job_id: string
          _lease_token: string
          _generated: number
          _failed: number
          _reason: string | null
        }
        Returns: boolean
      }
      get_certificate_generation: {
        Args: { _id: string }
        Returns: Json
      }
      get_certificate_lifecycle: {
        Args: { _certificate_id: string }
        Returns: Json
      }
      get_verification_funnel: {
        Args: { _organization_id: string; _days: number }
        Returns: Json
      }
      manage_certificate_lifecycle: {
        Args: {
          _certificate_id: string
          _action: string
          _reason: string
          _request_id: string
          _legacy_config?: Json
          _recipient_name?: string
        }
        Returns: string
      }
      queue_certificate_generation: {
        Args: {
          _organization_id: string
          _template_id: string
          _name: string
          _rows: Json
          _config: Json
          _verification_fields: string[]
        }
        Returns: string
      }
      queue_certificate_generation_v2: {
        Args: {
          _organization_id: string
          _name: string
          _rows: Json
          _designs: Json
          _request_id: string
        }
        Returns: string
      }
      issue_certificates: {
        Args: {
          _organization_id: string
          _name: string
          _rows: Json
          _designs: Json
          _request_id: string
          _valid_until?: string
        }
        Returns: string
      }
      correct_certificate_name: {
        Args: { _certificate_id: string; _recipient_name: string; _reason: string; _request_id: string }
        Returns: string
      }
      report_wrong_details: {
        Args: { _token: string; _message: string }
        Returns: undefined
      }
      list_certificate_reports: {
        Args: { _organization_id: string }
        Returns: {
          id: string
          message: string
          created_at: string
          certificate_id: string
          template_id: string
          recipient_name: string
          serial_number: string
          recipient_email: string | null
          recipient_phone: string | null
        }[]
      }
      resolve_certificate_report: {
        Args: { _report_id: string }
        Returns: undefined
      }
      update_certificate_generation: {
        Args: { _job_id: string; _lease_token: string; _generated: number; _failed: number }
        Returns: boolean
      }
      my_certificate_credit_balance: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      list_unneeded_print_files: {
        Args: { _organization_id: string }
        Returns: string[]
      }
      list_public_certificate_coupons: {
        Args: Record<PropertyKey, never>
        Returns: { code: string; discount_percent: number; ends_at: string | null }[]
      }
      quote_certificate_credits: {
        Args: { _quantity: number; _coupon?: string }
        Returns: { subtotal_paise: number; total_paise: number; discount_percent: number; coupon_code: string | null }[]
      }
      create_user_organization: {
        Args: { _name: string; _owner_id: string; _slug: string }
        Returns: string
      }
      get_org_branding_for_certificate: {
        Args: { _cert_id: string }
        Returns: {
          org_logo_url: string
          org_name: string
          verification_fields: string[]
        }[]
      }
      get_org_name_for_certificate: {
        Args: { _cert_id: string }
        Returns: string
      }
      is_org_admin: {
        Args: { _org_id: string; _user_id: string }
        Returns: boolean
      }
      is_org_member: {
        Args: { _org_id: string; _user_id: string }
        Returns: boolean
      }
      verify_certificate_by_token: {
        Args: { _token: string }
        Returns: {
          id: string
          issued_at: string
          organization_id: string
          recipient_data: Json
          recipient_name: string
          serial_number: string
          status: string
          valid_until: string | null
        }[]
      }
    }
    Enums: {
      [_ in never]: never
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
