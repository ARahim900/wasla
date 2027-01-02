import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Inspection, Property, Client } from "@/api/entities";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Printer, Loader2 } from "lucide-react";
import { createPageUrl } from "@/utils";
import { buildInspectionReportHTML, buildPrintableReportHTML } from "@/components/utils/htmlReportGenerator";
import { toast } from "sonner";

function buildReportData(inspection, client, property) {
  return {
    id: inspection?.id,
    client_name: inspection?.client_name || client?.name || 'N/A',
    inspector_name: inspection?.inspector_name || 'Wasla Inspector',
    inspection_date: inspection?.inspection_date || inspection?.created_date || inspection?.created_at || new Date().toISOString(),
    property_type: property?.property_type || inspection?.property_type || 'N/A',
    location: property?.address || inspection?.property_address || 'N/A',
    areas: Array.isArray(inspection?.areas) ? inspection.areas : [],
    recommendations: Array.isArray(inspection?.recommendations) ? inspection.recommendations : []
  };
}

export default function InspectionReport() {
  const navigate = useNavigate();
  const [inspection, setInspection] = useState(null);
  const [property, setProperty] = useState(null);
  const [client, setClient] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reportHTML, setReportHTML] = useState("");
  // Standalone, printable document opened in a new tab when the user prints.
  const [printHTML, setPrintHTML] = useState("");
  const [building, setBuilding] = useState(false);
  // Distinguishes "no id in URL" (bad link) from "id given but not found"
  // (record deleted). The empty-state below renders different copy for each.
  const [notFoundReason, setNotFoundReason] = useState(null); // 'no-id' | 'deleted' | null

  const urlParams = new URLSearchParams(window.location.search);
  const id = urlParams.get("id");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const res = await Inspection.filter({ id });
        const ins = res?.[0];
        if (!ins) {
          if (!cancelled) {
            setNotFoundReason('deleted');
            setLoading(false);
            toast.error('Inspection not found — it may have been deleted.');
          }
          return;
        }
        const [propRes, cliRes] = await Promise.all([
          ins.property_id ? Property.filter({ id: ins.property_id }) : Promise.resolve([null]),
          ins.client_id ? Client.filter({ id: ins.client_id }) : Promise.resolve([null])
        ]);
        if (cancelled) return;
        setInspection(ins);
        setProperty(propRes?.[0] || null);
        setClient(cliRes?.[0] || null);
      } catch (err) {
        console.error('Failed to load inspection report:', err);
        toast.error('Failed to load inspection.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    if (id) {
      load();
    } else {
      setNotFoundReason('no-id');
      setLoading(false);
    }
    return () => { cancelled = true; };
  }, [id]);

  useEffect(() => {
    if (!inspection) return;
    let cancelled = false;
    setBuilding(true);
    const data = buildReportData(inspection, client, property);
    // Build both the embedded preview (sandboxed iframe) and the standalone
    // printable document (opened in a new tab for reliable mobile printing).
    Promise.all([
      buildInspectionReportHTML(data),
      buildPrintableReportHTML(data)
    ])
      .then(([embedHTML, standaloneHTML]) => {
        if (!cancelled) {
          setReportHTML(embedHTML);
          setPrintHTML(standaloneHTML);
        }
      })
      .catch((err) => {
        console.error('Failed to build report HTML:', err);
        toast.error('Failed to generate report.');
      })
      .finally(() => {
        if (!cancelled) setBuilding(false);
      });
    return () => { cancelled = true; };
  }, [inspection, client, property]);

  const handlePrint = () => {
    if (!printHTML) {
      toast.error('Report is still preparing. Please try again in a moment.');
      return;
    }
    // Open the standalone report in a new tab and print from there. The tab is
    // opened synchronously inside the click handler so mobile pop-up blockers
    // permit it. Printing a top-level document works reliably everywhere —
    // including iOS Safari and Chrome Android — unlike iframe.contentWindow
    // .print(), which silently fails on most mobile browsers.
    const win = window.open('', '_blank');
    if (!win) {
      toast.error('Please allow pop-ups for this site, then tap Print again.');
      return;
    }
    win.document.open();
    win.document.write(printHTML);
    win.document.close();
  };

  if (loading) {
    return (
      <div className="p-8 text-center">
        <Loader2 className="h-6 w-6 animate-spin inline-block mr-2 text-primary" />
        Loading report...
      </div>
    );
  }

  if (!inspection) {
    const heading = notFoundReason === 'no-id'
      ? 'No report selected'
      : 'Report not found';
    const message = notFoundReason === 'no-id'
      ? 'This page needs an inspection ID. Pick one from the Inspections list.'
      : 'This inspection may have been deleted, or the link is incorrect.';
    return (
      <div className="p-8 text-center max-w-md mx-auto">
        <h2 className="text-xl font-semibold text-foreground mb-2">{heading}</h2>
        <p className="text-sm text-muted-foreground mb-4">{message}</p>
        <Button variant="outline" onClick={() => navigate(createPageUrl("Inspections"))}>
          <ArrowLeft className="w-4 h-4 mr-2" />Back to Inspections
        </Button>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto">
      <h1 className="sr-only">Inspection Report</h1>
      <div className="flex justify-between items-center gap-2 mb-4 print:hidden">
        <Button variant="outline" onClick={() => navigate(createPageUrl("Inspections"))} className="px-3 sm:px-4">
          <ArrowLeft className="w-4 h-4" />
          <span><span className="sr-only sm:not-sr-only">Back to </span>Inspections</span>
        </Button>
        <Button onClick={handlePrint} disabled={building || !printHTML} className="px-3 sm:px-4">
          <Printer className="w-4 h-4" />
          {building ? 'Preparing…' : 'Print / Save PDF'}
        </Button>
      </div>

      <div className="bg-muted rounded-md overflow-hidden border border-border">
        {reportHTML ? (
          // Sandboxed without allow-scripts: the report needs no JS in embed
          // mode (pagination is pure CSS; the toolbar is stripped). allow-
          // same-origin lets handlePrint call contentWindow.print(), and
          // allow-modals lets print() itself run. allow-scripts is omitted on
          // purpose — combined with allow-same-origin it would nullify the
          // sandbox entirely.
          <iframe
            title="Inspection Report"
            sandbox="allow-same-origin allow-modals"
            srcDoc={reportHTML}
            className="block h-[calc(100svh-168px-var(--tab-bar-height))] min-h-[400px] w-full border-0 bg-white md:h-[calc(100svh-160px)] md:min-h-[600px]"
          />
        ) : (
          <div className="p-12 text-center text-muted-foreground">
            <Loader2 className="h-6 w-6 animate-spin inline-block mr-2 text-primary" />
            Generating report...
          </div>
        )}
      </div>

      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          iframe[title="Inspection Report"],
          iframe[title="Inspection Report"] * { visibility: visible !important; }
          iframe[title="Inspection Report"] {
            position: fixed !important;
            inset: 0 !important;
            width: 100% !important;
            height: 100% !important;
            border: 0 !important;
          }
        }
      `}</style>
    </div>
  );
}
