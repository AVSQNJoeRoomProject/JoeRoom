import React, { useEffect } from "react";
import { CheckCircle2 } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";

import { useSession } from "../contexts/SessionContext";
import PageContainer from "../components/layout/PageContainer";
import StatusBadge from "../components/ui/StatusBadge";

const OrderConfirmation = () => {
  const { currentEmployee, resetSession } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const submittedEmployeeName = location.state?.submittedEmployeeName?.trim();
  const confirmationName = submittedEmployeeName || currentEmployee?.first_name || currentEmployee?.display_name?.split(/\s+/)[0];

  useEffect(() => {
    if (!confirmationName) {
      navigate("/employee-select", { replace: true });
      return undefined;
    }

    const timer = setTimeout(() => {
      resetSession();
      navigate("/employee-select");
    }, 3000);

    return () => clearTimeout(timer);
  }, [confirmationName, resetSession, navigate]);

  if (!confirmationName) return null;

  return (
    <PageContainer as="main" className="!h-dvh" contentClassName="!min-h-full !items-center !justify-center">
      <section data-testid="order-confirmation" className="flex w-full max-w-xl flex-col items-center justify-center rounded-panel border border-success/20 bg-surface p-8 text-center shadow-panel sm:p-12">
        <div className="flex h-20 w-20 items-center justify-center rounded-panel bg-success text-success-foreground motion-standard sm:h-24 sm:w-24" aria-hidden="true">
          <CheckCircle2 className="h-12 w-12 sm:h-14 sm:w-14" strokeWidth={2} />
        </div>
        <StatusBadge variant="success" className="mt-6">Order recorded</StatusBadge>
        <h1 className="mt-4 text-app-h1 font-bold text-ink">Thank you, {confirmationName}!</h1>
        <p className="mt-4 text-lg leading-7 text-muted-foreground sm:text-xl">Your order has been successfully recorded.</p>
        <p data-testid="order-confirmation-next-step" className="mt-6 text-sm font-semibold text-primary">Returning to employee selection shortly.</p>
      </section>
    </PageContainer>
  );
};

export default OrderConfirmation;
