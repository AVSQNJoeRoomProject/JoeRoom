const formatRemainingMinutes = (expiresAt, now) => {
  const minutes = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now.getTime()) / 60000));
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
  }
  return `${minutes} min`;
};

export const getBeerShoutBannerText = (shouts, now = new Date()) => {
  if (!shouts?.length) return "";
  if (shouts.length === 1) {
    const shout = shouts[0];
    return `${shout.shouter_name}'s shout is active — $${Number(shout.remaining_amount).toFixed(2)} left · ${formatRemainingMinutes(shout.expires_at, now)} remaining`;
  }

  const total = shouts.reduce((sum, shout) => sum + Number(shout.remaining_amount || 0), 0);
  const nextExpiry = shouts.reduce((soonest, shout) => (
    !soonest || new Date(shout.expires_at) < new Date(soonest.expires_at) ? shout : soonest
  ), null);
  return `${shouts.length} beer shouts are active — $${total.toFixed(2)} available · next one ends in ${formatRemainingMinutes(nextExpiry.expires_at, now)}`;
};

const BEER_SHOUT_CATEGORY = "Drinks (Alcoholic)";

export const shouldOfferBeerShout = ({ browseMode, category, selectedShout, activeShouts }) => (
  browseMode === "category"
  && category === BEER_SHOUT_CATEGORY
  && !selectedShout
  && Array.isArray(activeShouts)
  && activeShouts.length > 0
);

export const getBeerShoutCartBreakdown = (cart, selectedShout) => {
  if (!selectedShout) {
    return { shoutTotal: 0, paidTotal: cart.reduce(
      (total, item) => total + Number(item.price) * Number(item.quantity), 0,
    ) };
  }

  return cart.reduce((totals, item) => {
    const itemTotal = Number(item.price) * Number(item.quantity);
    if (item.category === BEER_SHOUT_CATEGORY) {
      totals.shoutTotal += itemTotal;
    } else {
      totals.paidTotal += itemTotal;
    }
    return totals;
  }, { shoutTotal: 0, paidTotal: 0 });
};

export const getBeerShoutCartTotal = (cartTotal, selectedShout, cart = []) => (
  selectedShout ? getBeerShoutCartBreakdown(cart, selectedShout).paidTotal : cartTotal
);

export const canAddBeerShoutItem = (cart, item, selectedShout) => {
  if (!selectedShout || item.category !== BEER_SHOUT_CATEGORY) return true;
  const currentAmount = cart.reduce(
    (total, cartItem) => (
      cartItem.category === BEER_SHOUT_CATEGORY
        ? total + Number(cartItem.price) * Number(cartItem.quantity)
        : total
    ),
    0,
  );
  const nextAmount = Math.round((currentAmount + Number(item.price)) * 100) / 100;
  return nextAmount <= Number(selectedShout.remaining_amount);
};

export const getUnusuallyLargeCartItems = (cart) => (
  cart.filter((item) => Number(item.quantity) >= 2)
);

export const requiresLargeOrderConfirmation = (cart, confirmation) => (
  confirmation !== true && getUnusuallyLargeCartItems(cart).length > 0
);

export const getBeerShoutExpiry = (duration, now = new Date()) => {
  const expiry = new Date(now);
  if (duration === "end-of-day") {
    expiry.setHours(23, 59, 59, 999);
  } else {
    expiry.setHours(expiry.getHours() + Number(duration));
  }
  return expiry.toISOString();
};

export const formatBeerShoutExpiry = (expiresAt) => new Intl.DateTimeFormat(
  undefined,
  { hour: "numeric", minute: "2-digit", weekday: "short" },
).format(new Date(expiresAt));
