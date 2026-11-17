export interface Profile {
  id: string; // matches auth.users.id
  name: string;
  email: string;
  college_id: string;
  college_name: string;
  branch: string;
  year: number; // e.g., 1, 2, 3, 4 for year of study or graduation year
  bio: string | null;
  photo_url: string;
  gender: 'male' | 'female' | 'other';
  looking_for: 'male' | 'female' | 'everyone';
  interests: string[];
  is_profile_complete: boolean;
  is_active: boolean;
  is_verified?: boolean;
  push_token?: string | null;
  created_at: string;
}

export interface College {
  id: string;
  name: string;
  domain: string; // e.g. "iitb.ac.in" for domain validation
  city: string;
  active: boolean;
  founded_by: string | null; // references Profile.id or admin user id
}

export type SwipeDirection = 'left' | 'right';

export interface Swipe {
  id: string;
  swiper_id: string; // references Profile.id
  swiped_id: string; // references Profile.id
  direction: SwipeDirection;
  college_id: string; // references College.id
  created_at: string;
}

export interface Match {
  id: string;
  user1_id: string; // references Profile.id (lexicographically smaller ID to avoid duplicates)
  user2_id: string; // references Profile.id (lexicographically larger ID)
  college_id: string; // references College.id
  created_at: string;
}

export interface Crush {
  id: string;
  crusher_id: string; // references Profile.id
  crushee_id: string; // references Profile.id
  college_id: string; // references College.id
  revealed: boolean;
  created_at: string;
}

export interface Message {
  id: string;
  match_id: string; // references Match.id
  sender_id: string; // references Profile.id
  content: string;
  read: boolean;
  created_at: string;
}

export interface SwipeQuota {
  id: string;
  user_id: string; // references Profile.id
  free_used: number;
  bonus_remaining: number;
  last_reset: string; // Timestamp
}

export type PaymentStatus = 'pending' | 'success' | 'failed';

export interface Payment {
  id: string;
  user_id: string; // references Profile.id
  razorpay_order_id: string;
  razorpay_payment_id: string | null;
  amount: number; // in INR Paisa or Rupees (let's keep number)
  swipes_added: number;
  status: PaymentStatus;
  created_at: string;
}
