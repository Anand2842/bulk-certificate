export interface CheckoutResult {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface CheckoutOptions {
  key: string;
  order_id: string;
  amount: number;
  currency: "INR";
  name: string;
  description: string;
  handler: (result: CheckoutResult) => void;
  modal: { ondismiss: () => void };
}

declare global {
  interface Window {
    Razorpay?: new (options: CheckoutOptions) => { open(): void };
  }
}

let scriptLoad: Promise<void> | undefined;

export async function openRazorpayCheckout(options: CheckoutOptions) {
  if (!window.Razorpay) {
    scriptLoad ??= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        script.remove();
        scriptLoad = undefined;
        reject(new Error("Could not load checkout. Try again."));
      };
      document.head.append(script);
    });
    await scriptLoad;
  }
  if (!window.Razorpay) throw new Error("Checkout is unavailable.");
  new window.Razorpay(options).open();
}
