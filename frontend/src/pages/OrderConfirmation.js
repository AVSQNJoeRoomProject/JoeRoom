import React, { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle } from 'lucide-react';
import { useSession } from '../contexts/SessionContext';

const OrderConfirmation = () => {
  const { currentEmployee, resetSession } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const submittedEmployeeName = location.state?.submittedEmployeeName?.trim();
  const confirmationName = submittedEmployeeName || currentEmployee?.first_name || currentEmployee?.display_name?.split(/\s+/)[0];

  useEffect(() => {
    if (!confirmationName) {
      navigate('/employee-select', { replace: true });
      return undefined;
    }
    const timer = setTimeout(() => {
      resetSession();
      navigate('/employee-select');
    }, 3000);

    return () => clearTimeout(timer);
  }, [confirmationName, resetSession, navigate]);

  if (!confirmationName) return null;

  return (
    <div className="flex h-dvh items-center justify-center overflow-y-auto bg-white p-4 sm:p-8">
      <div className="text-center max-w-2xl">
        <div className="flex items-center justify-center mb-8 animate-bounce">
          <CheckCircle className="h-20 w-20 text-emerald-600 sm:h-32 sm:w-32" strokeWidth={2} />
        </div>
        <h1 className="mb-4 text-4xl font-bold text-slate-900 sm:mb-6 sm:text-6xl" style={{fontFamily: 'Outfit'}}>
          Thank you, {confirmationName}!
        </h1>
        <p className="text-xl text-slate-600 sm:text-3xl" style={{fontFamily: 'DM Sans'}}>
          Your order has been successfully recorded.
        </p>
      </div>
    </div>
  );
};

export default OrderConfirmation;
