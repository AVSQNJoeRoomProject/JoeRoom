import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

const BACK_TARGETS = {
  '/ordering': '/employee-select',
  '/order-confirmation': '/employee-select',
  '/pie-day': '/employee-select',
  '/committee-login': '/employee-select',
  '/committee-dashboard': '/employee-select',
  '/menu-manager': '/committee-dashboard',
  '/employee-management': '/committee-dashboard',
  '/inventory': '/committee-dashboard',
  '/restock': '/inventory',
  '/storage': '/inventory',
  '/billing-export': '/committee-dashboard',
  '/export-history': '/committee-dashboard',
  '/sales-reports': '/committee-dashboard',
  '/inventory-reports': '/committee-dashboard',
  '/settings': '/committee-dashboard',
  '/order-management': '/committee-dashboard',
  '/pie-day-admin': '/committee-dashboard',
  '/pie-day-review': '/committee-dashboard',
};

export default function EscapeNavigation() {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.repeat) return;

      const visibleOverlays = Array.from(document.querySelectorAll('.fixed.inset-0'))
        .filter(element => element.offsetParent !== null);
      const topOverlay = visibleOverlays.at(-1);
      const overlayButtons = topOverlay ? Array.from(topOverlay.querySelectorAll('button')) : [];
      const closeAction = overlayButtons.find(button => !button.disabled && button.matches('[data-escape-close], [aria-label*="close" i]'))
        || overlayButtons.find(button => !button.disabled && /^(cancel|close|go back)$/i.test(button.textContent.trim()))
        || overlayButtons.find(button => !button.disabled && !button.textContent.trim() && button.querySelector('svg'))
        || Array.from(document.querySelectorAll('[data-escape-close]'))
          .filter(element => !element.disabled && element.offsetParent !== null)
          .at(-1);
      if (closeAction) {
        event.preventDefault();
        closeAction.click();
        return;
      }

      const requestedReturn = new URLSearchParams(location.search).get('return');
      const target = ['/pie-day-admin', '/pie-day-review'].includes(location.pathname) && requestedReturn === 'employee-select'
        ? '/employee-select'
        : BACK_TARGETS[location.pathname];
      if (target) {
        event.preventDefault();
        navigate(target);
      }
    };

    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [location.pathname, location.search, navigate]);

  return null;
}
