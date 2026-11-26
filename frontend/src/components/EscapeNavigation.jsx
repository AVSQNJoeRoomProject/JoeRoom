import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { clearMerchSession } from "../lib/merchSessionStorage";

const BACK_TARGETS = {
  "/ordering": "/employee-select",
  "/order-confirmation": "/employee-select",
  "/pie-day": "/employee-select",
  "/committee-login": "/employee-select",
  "/committee-dashboard": "/employee-select",
  "/merch": "/employee-select",
  "/menu-manager": "/committee-dashboard",
  "/employee-management": "/committee-dashboard",
  "/inventory": "/committee-dashboard",
  "/restock": "/inventory",
  "/storage": "/inventory",
  "/billing-export": "/committee-dashboard",
  "/export-history": "/committee-dashboard",
  "/sales-reports": "/committee-dashboard",
  "/inventory-reports": "/committee-dashboard",
  "/settings": "/committee-dashboard",
  "/order-management": "/committee-dashboard",
  "/pie-day-admin": "/committee-dashboard",
  "/pie-day-review": "/committee-dashboard",
};

const OPEN_OVERLAY_SELECTOR = [
  '[role="dialog"][aria-modal="true"]',
  '[role="alertdialog"][aria-modal="true"]',
  '[data-overlay="true"]',
].join(",");

const isVisible = (element) => {
  if (!element || element.hidden || element.getAttribute("aria-hidden") === "true") return false;

  const state = element.getAttribute("data-state");
  if (state && state !== "open") return false;

  const computedStyle = window.getComputedStyle(element);
  return computedStyle.display !== "none" && computedStyle.visibility !== "hidden";
};

const getOpenOverlay = () =>
  Array.from(document.querySelectorAll(OPEN_OVERLAY_SELECTOR)).filter(isVisible).at(-1);

const getCloseAction = (overlay) => {
  if (!overlay) return null;

  return Array.from(
    overlay.querySelectorAll(
      '[data-escape-close], [data-radix-dialog-close], [data-radix-alert-dialog-cancel], [aria-label*="close" i]',
    ),
  ).find((element) => !element.disabled && isVisible(element));
};

export default function EscapeNavigation() {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key !== "Escape" || event.repeat) return;

      const openOverlay = getOpenOverlay();
      if (openOverlay) {
        const closeAction = getCloseAction(openOverlay);
        if (closeAction) {
          event.preventDefault();
          closeAction.click();
        }
        return;
      }

      if (event.defaultPrevented) return;

      const requestedReturn = new URLSearchParams(location.search).get("return");
      const target =
        ["/pie-day-admin", "/pie-day-review"].includes(location.pathname) &&
        requestedReturn === "employee-select"
          ? "/employee-select"
          : BACK_TARGETS[location.pathname];
      if (target) {
        event.preventDefault();
        if (["/committee-dashboard", "/merch"].includes(location.pathname)) {
          clearMerchSession();
        }
        navigate(target);
      }
    };

    const captureOptions = { capture: true };
    window.addEventListener("keydown", handleEscape, captureOptions);
    return () => window.removeEventListener("keydown", handleEscape, captureOptions);
  }, [location.pathname, location.search, navigate]);

  return null;
}
