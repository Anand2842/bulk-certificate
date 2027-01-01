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
          auto_extend_months: number | null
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
          auto_extend_months?: number | null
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
          auto_extend_months?: number | null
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
          outcome: string | null
          print_issuance_id: string | null
          verified_at: string
        }
        Insert: {
          certificate_id?: string | null
          event_type?: string
          id?: string
          outcome?: string | null
          print_issuance_id?: string | null
          verified_at?: string
        }
        Update: {
          certificate_id?: string | null
          event_type?: string
          id?: string
          outcome?: string | null
          print_issuance_id?: string | null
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
          language: string | null
          organization_id: string
          pdf_url: string | null
          qr_code_url: string | null
          recipient_data: Json
          recipient_email: string | null
          recipient_name: string
          recipient_phone: string | null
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
          language?: string | null
          organization_id: string
          pdf_url?: string | null
          qr_code_url?: string | null
          recipient_data?: Json
          recipient_email?: string | null
          recipient_name: string
          recipient_phone?: string | null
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
          language?: string | null
          organization_id?: string
          pdf_url?: string | null
          qr_code_url?: string | null
          recipient_data?: Json
          recipient_email?: string | null
          recipient_name?: string
          recipient_phone?: string | null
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
          hide_introduction: boolean
          id: string
          language: string | null
          logo_url: string | null
          name: string
          owner_id: string
          share_caption: string | null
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
          hide_introduction?: boolean
          id?: string
          language?: string | null
          logo_url?: string | null
          name: string
          owner_id: string
          share_caption?: string | null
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
          hide_introduction?: boolean
          id?: string
          language?: string | null
          logo_url?: string | null
          name?: string
          owner_id?: string
          share_caption?: string | null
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
      add_api_key: {
        Args: {
          _name: string
          _organization_id: string
        }
        Returns: string
      }
      add_webhook: {
        Args: {
          _events: string[]
          _organization_id: string
          _url: string
        }
        Returns: string
      }
      answer_certificate_report: {
        Args: {
          _approve: boolean
          _details?: Json
          _name: string
          _reply: string
          _report_id: string
          _request_id: string
        }
        Returns: boolean
      }
      appeal_scan_offer: {
        Args: {
          _id: string
          _message: string
        }
        Returns: undefined
      }
      can_request_renewal: {
        Args: {
          _certificate_id: string
        }
        Returns: boolean
      }
      cancel_scheduled_emails: {
        Args: {
          _batch_id: string
        }
        Returns: number
      }
      compare_certificates: {
        Args: {
          _batch_id?: string
          _branch?: string
          _by: string
          _course?: string
          _from?: string
          _organization_id: string
          _template_id?: string
          _to?: string
        }
        Returns: Json
      }
      create_export_link: {
        Args: {
          _batch_id: string
          _days: number
          _password?: string
        }
        Returns: string
      }
      create_whatsapp_order: {
        Args: { _messages: number; _organization_id: string }
        Returns: Json
      }
      record_outreach_stop: {
        Args: { _email: string; _reason: string }
        Returns: boolean
      }
      support_outreach: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      support_set_outreach: {
        Args: { _daily_limit: number; _reason: string; _running: boolean }
        Returns: undefined
      }
      create_scan_offer_order: {
        Args: {
          _days: number
          _level: string
          _organization_id: string
        }
        Returns: Json
      }
      end_export_link: {
        Args: {
          _id: string
        }
        Returns: undefined
      }
      extend_certificates: {
        Args: {
          _batch_id?: string
          _certificate_ids?: string[]
          _organization_id: string
          _reason: string
          _until: string
        }
        Returns: number
      }
      get_batch_email_report: {
        Args: {
          _batch_id: string
        }
        Returns: Json
      }
      get_benchmark: {
        Args: {
          _organization_id: string
        }
        Returns: Json
      }
      get_certificate_counts: {
        Args: {
          _organization_id: string
        }
        Returns: Json
      }
      get_certificate_journey: {
        Args: {
          _batch_id?: string
          _branch?: string
          _course?: string
          _from?: string
          _organization_id: string
          _template_id?: string
          _to?: string
        }
        Returns: Json
      }
      get_certificate_usage: {
        Args: { _organization_id?: string; _issuer?: string }
        Returns: Json
      }
      get_cohorts: {
        Args: {
          _organization_id: string
        }
        Returns: Json
      }
      get_email_choice: {
        Args: {
          _token: string
        }
        Returns: Json
      }
      get_email_settings: {
        Args: {
          _organization_id: string
        }
        Returns: Json
      }
      get_export_link: {
        Args: {
          _token: string
        }
        Returns: Json
      }
      get_feedback: {
        Args: {
          _organization_id: string
        }
        Returns: Json
      }
      get_features: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_offer_results: {
        Args: {
          _offer_id: string
        }
        Returns: Json
      }
      get_recipient_certificate: {
        Args: { _token: string }
        Returns: Json
      }
      get_scan_offer: {
        Args: {
          _certificate_id: string
        }
        Returns: Json
      }
      get_top_sharers: {
        Args: {
          _batch_id?: string
          _branch?: string
          _course?: string
          _from?: string
          _organization_id: string
          _template_id?: string
          _to?: string
        }
        Returns: {
          checks: number
          code: string
          course: string
          id: string
          leads: number
          recipient_name: string
          shares: number
        }[]
      }
      list_connections: {
        Args: {
          _organization_id: string
        }
        Returns: Json
      }
      list_ending_certificates: {
        Args: {
          _days?: number
          _organization_id: string
        }
        Returns: {
          auto_extend_months: number
          batch_id: string
          batch_name: string
          id: string
          recipient_name: string
          serial_number: string
          valid_until: string
        }[]
      }
      list_export_links: {
        Args: {
          _batch_id: string
        }
        Returns: Json
      }
      list_scan_leads: {
        Args: {
          _before?: string
          _offer_id?: string
          _organization_id: string
          _status?: string
        }
        Returns: {
          batch: string
          consent: string
          course: string
          created_at: string
          doubtful: boolean
          headline: string
          history: Json
          id: string
          name: string
          offer_id: string
          phone: string
          serial_number: string
          status: string
          variant: string
        }[]
      }
      list_scan_offers: {
        Args: {
          _organization_id: string
        }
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
      log_recipient_share: {
        Args: {
          _platform: string
          _token: string
        }
        Returns: undefined
      }
      log_report_event: {
        Args: {
          _event: string
          _organization_id: string
        }
        Returns: undefined
      }
      log_scan_offer: {
        Args: {
          _certificate_id: string
          _event: string
          _offer_id?: string
        }
        Returns: undefined
      }
      open_export_link: {
        Args: {
          _password?: string
          _skip?: number
          _token: string
        }
        Returns: Json
      }
      queue_certificate_emails: {
        Args: {
          _batch_id?: string
          _cc?: string
          _certificate_id?: string
          _email?: string
          _reply_to?: string
          _send_at?: string
        }
        Returns: Json
      }
      remove_connection: {
        Args: {
          _id?: string
          _kind: string
          _organization_id: string
        }
        Returns: undefined
      }
      report_scan_offer: {
        Args: {
          _certificate_id: string
          _detail?: string
          _offer_id: string
          _reason: string
        }
        Returns: undefined
      }
      request_correction: {
        Args: {
          _message: string
          _name: string
          _token: string
        }
        Returns: undefined
      }
      request_renewal: {
        Args: {
          _certificate_id: string
          _consent: string
          _name: string
          _phone: string
          _website?: string
        }
        Returns: undefined
      }
      require_email_sender: {
        Args: { _organization_id: string }
        Returns: undefined
      }
      restart_webhook: {
        Args: {
          _id: string
        }
        Returns: undefined
      }
      save_email_settings: {
        Args: {
          _organization_id: string
          _settings: Json
        }
        Returns: undefined
      }
      save_feedback: {
        Args: {
          _organization_id: string
          _score: number
          _words: string
        }
        Returns: string
      }
      save_scan_offer: {
        Args: {
          _id?: string
          _offer: Json
          _organization_id: string
        }
        Returns: string
      }
      set_auto_extend: {
        Args: {
          _batch_id: string
          _months: number
        }
        Returns: undefined
      }
      set_scan_lead_status: {
        Args: {
          _id: string
          _status: string
        }
        Returns: undefined
      }
      set_scan_offer_status: {
        Args: {
          _id: string
          _publish: boolean
        }
        Returns: string
      }
      set_testimonial_permission: {
        Args: {
          _feedback_id: string
          _logo: boolean
          _places: string[]
          _speaker: string
        }
        Returns: undefined
      }
      start_crm_connection: {
        Args: {
          _organization_id: string
        }
        Returns: string
      }
      start_offer_trial: {
        Args: {
          _organization_id: string
        }
        Returns: string
      }
      stop_certificate_emails: {
        Args: {
          _token: string
        }
        Returns: boolean
      }
      submit_scan_lead: {
        Args: {
          _certificate_id: string
          _consent: string
          _name: string
          _offer_id: string
          _phone: string
          _website?: string
        }
        Returns: undefined
      }
      support_decide_offer: {
        Args: {
          _allow: boolean
          _id: string
          _reason: string
          _seen?: string
        }
        Returns: undefined
      }
      support_feedback: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      support_offer_queue: {
        Args: { _organization_id?: string }
        Returns: Json
      }
      support_resume_email: {
        Args: {
          _organization_id: string
          _reason: string
        }
        Returns: undefined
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
      redeem_free_credit_code: { Args: { _code: string }; Returns: number | null }
      support_free_credit_codes: {
        Args: never
        Returns: { code: string; quantity: number; used: number; max_uses: number; ends_at: string; enabled: boolean }[]
      }
      support_save_free_credit_code: {
        Args: { _code: string; _quantity: number; _max_uses: number; _ends_at: string; _enabled: boolean; _reason: string }
        Returns: undefined
      }
      support_set_feature: {
        Args: {
          _name: string
          _on: boolean
          _reason: string
        }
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
      get_introductions: {
        Args: { _organization_id: string }
        Returns: Json
      }
      get_monthly_report: {
        Args: { _organization_id: string; _month: string }
        Returns: Json
      }
      support_clear_test_data: {
        Args: { _organization_id: string; _reason: string; _request_id: string }
        Returns: undefined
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
      open_report_email: {
        Args: { _id: string }
        Returns: undefined
      }
      support_report_emails: {
        Args: { _days: number }
        Returns: Json
      }
      support_scoreboard: {
        Args: { _days: number }
        Returns: Json
      }
      log_certificate_verification: {
        Args: {
          _city?: string
          _region?: string
          _token: string
          _typed?: boolean
          _user_agent: string
        }
        Returns: undefined
      }
      log_certificate_verification_cta: {
        Args: { _token: string }
        Returns: undefined
      }
      get_certificate_verification_page: {
        Args: {
          _token: string
        }
        Returns: {
          brand_accent_color: string | null
          brand_primary_color: string | null
          id: string
          issued_at: string
          language: string | null
          org_logo_url: string | null
          org_name: string
          organization_id: string
          recipient_data: Json
          recipient_name: string
          serial_number: string
          show_qertiva: boolean
          status: string
          valid_until: string | null
          verification_cta_label: string | null
          verification_cta_url: string | null
          verification_description: string | null
          verification_fields: string[]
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
      correct_certificate: {
        Args: { _certificate_id: string; _recipient_name: string; _details: Json; _reason: string; _request_id: string }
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
          requested_name: string | null
          status: string
        }[]
      }
      resolve_certificate_report: {
        Args: { _report_id: string }
        Returns: undefined
      }
      support_set_test_organization: {
        Args: {
          _on: boolean
          _organization_id: string
          _reason: string
        }
        Returns: undefined
      }
      support_test_messages: {
        Args: Record<PropertyKey, never>
        Returns: Json[]
      }
      support_unblock_offers: {
        Args: {
          _organization_id: string
          _reason: string
        }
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
