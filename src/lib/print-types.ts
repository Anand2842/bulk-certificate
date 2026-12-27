export type PrintStatus = "draft" | "proof_sent" | "changes_requested" | "approved" | "print_ready" | "printed" | "delivered" | "closed";
export type Paper = "a4" | "letter";

export interface PrintDetails {
  event_name: string;
  organizer: string;
  vendor_name: string;
  title: string;
  event_date: string;
  due_date: string;
  paper: Paper;
  stock: string;
  quote: string;
  artwork_path: string;
  safe_mm: number;
  name_y: number;
  name_size: number;
  name_color: string;
  minimal: boolean;
  vendor_line: boolean;
}

export interface Attendee {
  attendee_id: string;
  recipient_name: string;
}

export interface PrintRecipient extends Attendee {
  serial_number: string;
  verification_token: string;
}

type PrintJob = PrintDetails & { id: string; organization_id: string; status: PrintStatus; revision: number };
export type PrintSummary = PrintJob & { quantity: number; generation_status?: PrintGeneration["status"] | null };
export type PrintOrder = PrintJob & { roster: PrintRecipient[]; upload_token: string; updated_at: string };

export interface PrintProof {
  id: string;
  token: string;
  version: number;
  status: "sent" | "changes_requested" | "approved" | "superseded";
  sample_path: string;
  press_path: string | null;
  print_rows: PrintRecipient[];
  note: string | null;
  approved_at: string | null;
  released_at: string | null;
  expires_at: string;
}

export interface PrintIssuance extends PrintRecipient {
  id: string;
  page_index: number;
  press_path: string;
  reprints: number;
}

export interface PrintOrderView {
  order: PrintOrder;
  vendor: string;
  balance: number;
  can_manage: boolean;
  proofs: PrintProof[];
  print_rows: PrintRecipient[];
  issued: PrintIssuance[];
}

export interface PrintGeneration {
  id: string;
  proof_id: string;
  status: "queued" | "rendering" | "uploading" | "succeeded" | "failed" | "cancelled";
  pages_done: number;
  pages_total: number;
  attempts: number;
  last_error: "render" | "storage" | "credits" | "interrupted" | "approval" | null;
}

export interface PrintPressExport {
  id: string;
  status: "queued" | "rendering" | "uploading" | "succeeded" | "failed";
  profile_name: string;
  profile_path: string;
  pages_total: number;
  output_path: string | null;
  last_error: "render" | "storage" | "profile" | "preflight" | "approval" | "interrupted" | null;
}

export interface OrganizerProof {
  vendor: string;
  logo: string | null;
  organizer: string;
  event_name: string;
  title: string;
  version: number;
  status: PrintProof["status"];
  note: string | null;
  sample_path: string;
  sample_signature: string;
  roster: Pick<PrintRecipient, "recipient_name" | "serial_number">[];
}

export interface OrganizerUpload {
  event_name: string;
  vendor: string;
  revision: number;
}

export type PrintDeskFunctions<Json> = {
  list_print_orders: { Args: { _organization_id: string }; Returns: Json };
  get_print_order: { Args: { _id: string }; Returns: Json };
  save_print_order: { Args: { _id: string; _organization_id: string; _revision: number; _details: Json }; Returns: string };
  save_print_roster: { Args: { _id: string; _revision: number; _rows: Json; _merge: boolean; _upload_token?: string }; Returns: undefined };
  get_print_upload: { Args: { _id: string; _token: string }; Returns: Json };
  publish_print_proof: { Args: { _id: string; _revision: number; _path: string; _signature: string }; Returns: undefined };
  get_print_proof: { Args: { _token: string }; Returns: Json };
  respond_print_proof: { Args: { _token: string; _approved: boolean; _note: string }; Returns: undefined };
  release_print_order: { Args: { _id: string; _revision: number; _proof_id: string; _path: string }; Returns: undefined };
  queue_print_generation: { Args: { _id: string; _revision: number; _proof_id: string }; Returns: string };
  get_print_generation: { Args: { _id: string }; Returns: Json };
  get_print_press_export: { Args: { _proof_id: string }; Returns: Json };
  queue_print_press_export: {
    Args: { _id: string; _proof_id: string; _profile_path: string; _profile_name: string };
    Returns: string;
  };
  advance_print_order: { Args: { _id: string; _revision: number; _status: string }; Returns: undefined };
  record_print_reprint: { Args: { _id: string; _issuance_id: string; _reason: string }; Returns: undefined };
  verify_print_certificate: { Args: { _token: string }; Returns: Json };
};

