import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Calendar, FileText, RefreshCw } from 'lucide-react';
import { format } from 'date-fns';

import { Button } from '../components/ui/button';
import { StatePanel } from '../components/ui/StatePanel';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const formatAmount = (value) => {
  const amount = Number(value || 0);
  return amount < 0 ? `-$${Math.abs(amount).toFixed(2)}` : `$${amount.toFixed(2)}`;
};

const amountClass = (value) => Number(value || 0) < 0 ? 'text-credit' : 'text-success';

const ExportHistory = () => {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const navigate = useNavigate();

  const loadHistory = async () => {
    try {
      setError(false);
      const response = await axios.get(`${API}/billing/history`);
      setHistory(response.data);
    } catch (loadError) {
      console.error('Failed to load export history:', loadError);
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  const retry = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await loadHistory();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="h-dvh overflow-y-auto overscroll-contain bg-canvas p-3 sm:p-5">
      <main className="mx-auto max-w-6xl space-y-5 pb-8">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <Button variant="ghost" size="sm" className="-ml-3 w-fit justify-start px-3 text-muted-foreground" onClick={() => navigate('/committee-dashboard')}>
              <ArrowLeft aria-hidden="true" />
              Back to dashboard
            </Button>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-control bg-primary/10 text-primary">
                <Calendar className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-app-h1 font-semibold tracking-tight text-ink">Export history</h1>
                <p className="mt-1 text-app-sm leading-6 text-muted-foreground">Permanent records of completed billing exports and the periods they covered.</p>
              </div>
            </div>
          </div>
          <Button variant="outline" loading={refreshing} loadingLabel="Refreshing..." onClick={retry}>
            <RefreshCw aria-hidden="true" />
            Refresh
          </Button>
        </header>

        {loading ? (
          <StatePanel variant="loading" title="Loading export history" description="Checking saved billing snapshots." />
        ) : error ? (
          <StatePanel
            variant="error"
            title="Export history could not be loaded"
            description="The local billing service did not return the saved export records."
            action={<Button variant="primary" loading={refreshing} loadingLabel="Retrying..." onClick={retry}>Try again</Button>}
          />
        ) : history.length === 0 ? (
          <StatePanel
            variant="empty"
            title="No exports yet"
            description="Completed billing exports will appear here with their period, order count, and total."
            action={<Button variant="outline" onClick={() => navigate('/billing-export')}>Open billing export</Button>}
          />
        ) : (
          <section className="overflow-hidden rounded-panel border border-border bg-surface shadow-panel" aria-label="Saved billing exports">
            <div className="border-b border-border bg-muted/40 px-4 py-3 sm:px-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-app-h2 font-semibold text-ink">Saved exports</h2>
                  <p className="mt-1 text-app-sm text-muted-foreground">{history.length} completed export{history.length === 1 ? '' : 's'}.</p>
                </div>
                <FileText className="h-6 w-6 text-primary" aria-hidden="true" />
              </div>
            </div>

            <div className="space-y-3 p-3 md:hidden">
              {history.map((record) => (
                <article key={record.id} className="rounded-control border border-border bg-canvas p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold text-ink">{format(new Date(record.export_date), 'MMM d, yyyy h:mm a')}</h3>
                      <p className="mt-1 text-app-sm text-muted-foreground">{format(new Date(record.start_date), 'MMM d, yyyy')} to {format(new Date(record.end_date), 'MMM d, yyyy')}</p>
                    </div>
                    <Calendar className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-app-xs font-medium text-muted-foreground">Orders</p>
                      <p className="mt-1 font-semibold tabular-nums text-ink">{record.total_orders}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-app-xs font-medium text-muted-foreground">Total amount</p>
                      <p className={`mt-1 font-semibold tabular-nums ${amountClass(record.total_amount)}`}>{formatAmount(record.total_amount)}</p>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <Table className="min-w-[720px]">
                <TableHeader className="bg-muted/40">
                  <TableRow>
                    <TableHead>Export date</TableHead>
                    <TableHead>Period start</TableHead>
                    <TableHead>Period end</TableHead>
                    <TableHead className="text-right">Total orders</TableHead>
                    <TableHead className="text-right">Total amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((record) => (
                    <TableRow key={record.id}>
                      <TableCell className="font-semibold text-ink">{format(new Date(record.export_date), 'MMM d, yyyy h:mm a')}</TableCell>
                      <TableCell className="text-muted-foreground">{format(new Date(record.start_date), 'MMM d, yyyy')}</TableCell>
                      <TableCell className="text-muted-foreground">{format(new Date(record.end_date), 'MMM d, yyyy')}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums text-ink">{record.total_orders}</TableCell>
                      <TableCell className={`text-right font-semibold tabular-nums ${amountClass(record.total_amount)}`}>{formatAmount(record.total_amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
};

export default ExportHistory;
