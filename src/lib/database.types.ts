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
      credit_logs: {
        Row: {
          amount: number
          balance_after: number
          created_at: string | null
          description: string | null
          description_en: string | null
          description_ko: string | null
          id: string
          reference_id: string | null
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance_after: number
          created_at?: string | null
          description?: string | null
          description_en?: string | null
          description_ko?: string | null
          id?: string
          reference_id?: string | null
          type: string
          user_id: string
        }
        Update: {
          amount?: number
          balance_after?: number
          created_at?: string | null
          description?: string | null
          description_en?: string | null
          description_ko?: string | null
          id?: string
          reference_id?: string | null
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "credit_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          created_at: string | null
          id: string
          name: string
          phone: string | null
          total_debt: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          name: string
          phone?: string | null
          total_debt?: number | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          name?: string
          phone?: string | null
          total_debt?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      debts: {
        Row: {
          amount: number
          created_at: string | null
          customer_id: string
          description: string | null
          due_date: string | null
          id: string
          signature_data: string | null
          status: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          created_at?: string | null
          customer_id: string
          description?: string | null
          due_date?: string | null
          id?: string
          signature_data?: string | null
          status?: string | null
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string | null
          customer_id?: string
          description?: string | null
          due_date?: string | null
          id?: string
          signature_data?: string | null
          status?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "debts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      deposit_ledger: {
        Row: {
          created_at: string
          credited: number
          id: string
          method: string
          paid_amount: number
          ref_no: string
          request_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credited: number
          id?: string
          method: string
          paid_amount: number
          ref_no: string
          request_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          credited?: number
          id?: string
          method?: string
          paid_amount?: number
          ref_no?: string
          request_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deposit_ledger_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "deposit_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deposit_ledger_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      deposit_requests: {
        Row: {
          amount: number
          created_at: string | null
          expires_at: string
          from_wallet: string | null
          id: string
          method: string
          proof_image_url: string | null
          reference_no: string | null
          status: string | null
          unique_amount: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string | null
          expires_at: string
          from_wallet?: string | null
          id?: string
          method: string
          proof_image_url?: string | null
          reference_no?: string | null
          status?: string | null
          unique_amount: number
          user_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string | null
          expires_at?: string
          from_wallet?: string | null
          id?: string
          method?: string
          proof_image_url?: string | null
          reference_no?: string | null
          status?: string | null
          unique_amount?: number
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "deposit_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      gcash_device_heartbeats: {
        Row: {
          app_version: string | null
          battery_level: number | null
          created_at: string
          device_id: string
          device_name: string | null
          is_charging: boolean | null
          last_seen_at: string
          listener_enabled: boolean | null
          pending_queue_count: number
        }
        ComputedFields: never
        Insert: {
          app_version?: string | null
          battery_level?: number | null
          created_at?: string
          device_id: string
          device_name?: string | null
          is_charging?: boolean | null
          last_seen_at?: string
          listener_enabled?: boolean | null
          pending_queue_count?: number
        }
        Update: {
          app_version?: string | null
          battery_level?: number | null
          created_at?: string
          device_id?: string
          device_name?: string | null
          is_charging?: boolean | null
          last_seen_at?: string
          listener_enabled?: boolean | null
          pending_queue_count?: number
        }
        Relationships: []
      }
      gcash_webhook_logs: {
        Row: {
          created_at: string
          device_id: string | null
          id: string
          is_hash_ref: boolean
          matched_request_id: string | null
          package_name: string | null
          parsed_amount: number | null
          parsed_ref_no: string | null
          raw_message: string
          reason: string | null
          source: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device_id?: string | null
          id?: string
          is_hash_ref?: boolean
          matched_request_id?: string | null
          package_name?: string | null
          parsed_amount?: number | null
          parsed_ref_no?: string | null
          raw_message: string
          reason?: string | null
          source?: string
          status: string
        }
        Update: {
          created_at?: string
          device_id?: string | null
          id?: string
          is_hash_ref?: boolean
          matched_request_id?: string | null
          package_name?: string | null
          parsed_amount?: number | null
          parsed_ref_no?: string | null
          raw_message?: string
          reason?: string | null
          source?: string
          status?: string
        }
        Relationships: []
      }
      inventory: {
        Row: {
          created_at: string | null
          id: string
          name: string
          price: number | null
          sku: string | null
          stock: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          name: string
          price?: number | null
          sku?: string | null
          stock?: number | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          name?: string
          price?: number | null
          sku?: string | null
          stock?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_logs: {
        Row: {
          barcode: string
          created_at: string | null
          id: string
          price: number
          quantity_change: number
          type: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          barcode: string
          created_at?: string | null
          id?: string
          price?: number
          quantity_change: number
          type: string
          user_id?: string | null
        }
        Update: {
          barcode?: string
          created_at?: string | null
          id?: string
          price?: number
          quantity_change?: number
          type?: string
          user_id?: string | null
        }
        Relationships: []
      }
      ledgers: {
        Row: {
          amount: number
          created_at: string | null
          customer_id: string | null
          description: string | null
          due_date: string | null
          id: string
          type: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string | null
          customer_id?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          type: string
          user_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string | null
          customer_id?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          type?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ledgers_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledgers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      loan_documents: {
        Row: {
          created_at: string
          doc_type: string
          file_name: string | null
          file_path: string
          file_size: number | null
          id: string
          loan_id: string
          mime_type: string | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          uploader_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          doc_type: string
          file_name?: string | null
          file_path: string
          file_size?: number | null
          id?: string
          loan_id: string
          mime_type?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          uploader_id: string
        }
        Update: {
          created_at?: string
          doc_type?: string
          file_name?: string | null
          file_path?: string
          file_size?: number | null
          id?: string
          loan_id?: string
          mime_type?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          uploader_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "loan_documents_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_documents_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_documents_uploader_id_fkey"
            columns: ["uploader_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      loan_payments: {
        Row: {
          amount: number
          created_at: string | null
          gateway_response: Json | null
          id: string
          loan_id: string
          method: string
          payer_id: string | null
          reference_no: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          created_at?: string | null
          gateway_response?: Json | null
          id?: string
          loan_id: string
          method?: string
          payer_id?: string | null
          reference_no?: string | null
          status?: string
        }
        Update: {
          amount?: number
          created_at?: string | null
          gateway_response?: Json | null
          id?: string
          loan_id?: string
          method?: string
          payer_id?: string | null
          reference_no?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "loan_payments_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
        ]
      }
      loans: {
        Row: {
          amount: number
          borrower_id: string | null
          collection_terms: string | null
          created_at: string | null
          default_terms: string | null
          description: string | null
          due_date: string | null
          fee_credit: number
          fee_refunded: boolean
          id: string
          installment_amount: number | null
          installment_count: number
          interest_rate: number | null
          late_fee: number
          lender_id: string | null
          net_proceeds: number | null
          paid_at: string | null
          payment_method: string | null
          payment_reference: string | null
          penalty_interest_rate: number
          prepayment_terms: string | null
          principal_amount: number | null
          processing_fee: number
          repay_amount: number
          repayment_schedule: Json | null
          required_documents: NonNullable<Json>
          signature_data: string | null
          status: string | null
          term_days: number | null
          terms_accepted_at: string | null
          total_interest: number | null
          verification_evidence: Json | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          borrower_id?: string | null
          collection_terms?: string | null
          created_at?: string | null
          default_terms?: string | null
          description?: string | null
          due_date?: string | null
          fee_credit?: number
          fee_refunded?: boolean
          id?: string
          installment_amount?: number | null
          installment_count?: number
          interest_rate?: number | null
          late_fee?: number
          lender_id?: string | null
          net_proceeds?: number | null
          paid_at?: string | null
          payment_method?: string | null
          payment_reference?: string | null
          penalty_interest_rate?: number
          prepayment_terms?: string | null
          principal_amount?: number | null
          processing_fee?: number
          repay_amount: number
          repayment_schedule?: Json | null
          required_documents?: NonNullable<Json>
          signature_data?: string | null
          status?: string | null
          term_days?: number | null
          terms_accepted_at?: string | null
          total_interest?: number | null
          verification_evidence?: Json | null
        }
        Update: {
          amount?: number
          borrower_id?: string | null
          collection_terms?: string | null
          created_at?: string | null
          default_terms?: string | null
          description?: string | null
          due_date?: string | null
          fee_credit?: number
          fee_refunded?: boolean
          id?: string
          installment_amount?: number | null
          installment_count?: number
          interest_rate?: number | null
          late_fee?: number
          lender_id?: string | null
          net_proceeds?: number | null
          paid_at?: string | null
          payment_method?: string | null
          payment_reference?: string | null
          penalty_interest_rate?: number
          prepayment_terms?: string | null
          principal_amount?: number | null
          processing_fee?: number
          repay_amount?: number
          repayment_schedule?: Json | null
          required_documents?: NonNullable<Json>
          signature_data?: string | null
          status?: string | null
          term_days?: number | null
          terms_accepted_at?: string | null
          total_interest?: number | null
          verification_evidence?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "loans_borrower_id_fkey"
            columns: ["borrower_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loans_lender_id_fkey"
            columns: ["lender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      matching_requests: {
        Row: {
          amount: number
          borrower_id: string | null
          collection_terms: string | null
          created_at: string | null
          default_terms: string | null
          description: string | null
          due_date: string | null
          id: string
          installment_count: number
          interest_rate: number | null
          late_fee: number
          lender_id: string | null
          overdue_policy: string | null
          penalty_interest_rate: number
          prepayment_terms: string | null
          processing_fee: number
          required_documents: NonNullable<Json>
          status: string | null
          term_days: number | null
          type: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          borrower_id?: string | null
          collection_terms?: string | null
          created_at?: string | null
          default_terms?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          installment_count?: number
          interest_rate?: number | null
          late_fee?: number
          lender_id?: string | null
          overdue_policy?: string | null
          penalty_interest_rate?: number
          prepayment_terms?: string | null
          processing_fee?: number
          required_documents?: NonNullable<Json>
          status?: string | null
          term_days?: number | null
          type?: string | null
        }
        Update: {
          amount?: number
          borrower_id?: string | null
          collection_terms?: string | null
          created_at?: string | null
          default_terms?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          installment_count?: number
          interest_rate?: number | null
          late_fee?: number
          lender_id?: string | null
          overdue_policy?: string | null
          penalty_interest_rate?: number
          prepayment_terms?: string | null
          processing_fee?: number
          required_documents?: NonNullable<Json>
          status?: string | null
          term_days?: number | null
          type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "matching_requests_borrower_id_fkey"
            columns: ["borrower_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matching_requests_lender_id_fkey"
            columns: ["lender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          created_at: string | null
          id: string
          is_read: boolean | null
          message: string
          title: string
          type: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          is_read?: boolean | null
          message: string
          title: string
          type?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          is_read?: boolean | null
          message?: string
          title?: string
          type?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      payment_proofs: {
        Row: {
          ai_verification: Json | null
          amount_claimed: number
          auto_confirm_deadline: string
          confirmed_at: string | null
          confirmed_by: string | null
          created_at: string | null
          deposited_at: string | null
          gcash_reference: string | null
          id: string
          loan_id: string | null
          payment_method: string | null
          screenshot_url: string
          status: string
          submitted_at: string
          submitter_id: string
          wallet_address: string | null
        }
        ComputedFields: never
        Insert: {
          ai_verification?: Json | null
          amount_claimed?: number
          auto_confirm_deadline?: string
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string | null
          deposited_at?: string | null
          gcash_reference?: string | null
          id?: string
          loan_id?: string | null
          payment_method?: string | null
          screenshot_url: string
          status?: string
          submitted_at?: string
          submitter_id: string
          wallet_address?: string | null
        }
        Update: {
          ai_verification?: Json | null
          amount_claimed?: number
          auto_confirm_deadline?: string
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string | null
          deposited_at?: string | null
          gcash_reference?: string | null
          id?: string
          loan_id?: string | null
          payment_method?: string | null
          screenshot_url?: string
          status?: string
          submitted_at?: string
          submitter_id?: string
          wallet_address?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_proofs_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          created_at: string | null
          debt_id: string
          id: string
          method: string | null
          paid_at: string | null
          reference_no: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          created_at?: string | null
          debt_id: string
          id?: string
          method?: string | null
          paid_at?: string | null
          reference_no?: string | null
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string | null
          debt_id?: string
          id?: string
          method?: string | null
          paid_at?: string | null
          reference_no?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_debt_id_fkey"
            columns: ["debt_id"]
            isOneToOne: false
            referencedRelation: "debts"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          credit: number | null
          email: string | null
          full_name: string | null
          gcash_number: string | null
          gcash_qr_url: string | null
          id: string
          id_back_url: string | null
          id_back_url_2: string | null
          id_expiry_date: string | null
          id_front_url: string | null
          id_front_url_2: string | null
          id_number: string | null
          is_admin: boolean | null
          is_verified: boolean | null
          phone: string | null
          rejected_reason: string | null
          selfie_url: string | null
          solana_wallet: string | null
          trust_score: number | null
          trust_tier: Database["public"]["Enums"]["user_tier"] | null
          updated_at: string | null
          verification_status: string | null
        }
        ComputedFields: never
        Insert: {
          credit?: number | null
          email?: string | null
          full_name?: string | null
          gcash_number?: string | null
          gcash_qr_url?: string | null
          id: string
          id_back_url?: string | null
          id_back_url_2?: string | null
          id_expiry_date?: string | null
          id_front_url?: string | null
          id_front_url_2?: string | null
          id_number?: string | null
          is_admin?: boolean | null
          is_verified?: boolean | null
          phone?: string | null
          rejected_reason?: string | null
          selfie_url?: string | null
          solana_wallet?: string | null
          trust_score?: number | null
          trust_tier?: Database["public"]["Enums"]["user_tier"] | null
          updated_at?: string | null
          verification_status?: string | null
        }
        Update: {
          credit?: number | null
          email?: string | null
          full_name?: string | null
          gcash_number?: string | null
          gcash_qr_url?: string | null
          id?: string
          id_back_url?: string | null
          id_back_url_2?: string | null
          id_expiry_date?: string | null
          id_front_url?: string | null
          id_front_url_2?: string | null
          id_number?: string | null
          is_admin?: boolean | null
          is_verified?: boolean | null
          phone?: string | null
          rejected_reason?: string | null
          selfie_url?: string | null
          solana_wallet?: string | null
          trust_score?: number | null
          trust_tier?: Database["public"]["Enums"]["user_tier"] | null
          updated_at?: string | null
          verification_status?: string | null
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          created_at: string | null
          id: string
          subscription: NonNullable<Json>
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          subscription: NonNullable<Json>
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          subscription?: NonNullable<Json>
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      system_settings: {
        Row: {
          description: string | null
          key: string
          updated_at: string | null
          value: string
          value_text: string | null
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          key: string
          updated_at?: string | null
          value: string
          value_text?: string | null
        }
        Update: {
          description?: string | null
          key?: string
          updated_at?: string | null
          value?: string
          value_text?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_adjust_credit: {
        Args: { p_amount: number; p_reason: string; p_user_id: string }
        Returns: Json
      }
      admin_process_deposit: { Args: { p_request_id: string }; Returns: Json }
      auto_confirm_payment_proofs: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      calculate_tier: { Args: { score: number }; Returns: string }
      complete_gcash_deposit: {
        Args: { p_received_amount: number; p_ref_no: string; p_secret?: string }
        Returns: Json
      }
      complete_solana_deposit: {
        Args: {
          p_amount: number
          p_from_wallet: string
          p_method: string
          p_secret?: string
          p_tx_id: string
        }
        Returns: Json
      }
      determine_trust_tier: {
        Args: { score: number }
        Returns: Database["public"]["Enums"]["user_tier"]
      }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      mark_overdue_loans: { Args: Record<PropertyKey, never>; Returns: number }
    }
    Enums: {
      user_tier: "Iron" | "Bronze" | "Silver" | "Gold" | "Platinum" | "Diamond"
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
      user_tier: ["Iron", "Bronze", "Silver", "Gold", "Platinum", "Diamond"],
    },
  },
} as const
