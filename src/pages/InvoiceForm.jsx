
import React, { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Invoice, Client, Inspection, Property } from "@/api/entities"; // Added Property
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ArrowLeft, Mail, Printer, Save, Plus, Trash2 } from "lucide-react";
import { createPageUrl } from "@/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { toast } from "sonner";
import { addDays, format } from 'date-fns';
import { RATE_PER_SQM, formatPropertyType } from "@/lib/pricing";
import { localDateString } from "@/lib/dates";
import { buildInvoiceHTML } from "@/components/utils/invoiceHtmlGenerator";

const PRINTED_FIELDS = [
  "invoice_number", "client_id", "issue_date", "due_date", "status", "items",
  "tax_rate", "notes", "payment_terms",
];

export default function InvoiceForm() {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const location = useLocation();
  
  const [invoice, setInvoice] = useState(null);
  const [clients, setClients] = useState([]);
  const [inspections, setInspections] = useState([]);
  const [properties, setProperties] = useState([]); // Added properties state
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isLocked, setIsLocked] = useState(false); // paid invoices are read-only until explicitly unlocked
  const [pendingStatus, setPendingStatus] = useState(null); // status change awaiting unlock confirmation
  // Tracks whether the user actively changed the inspection selection this
  // session — auto-populate must never fire just because an existing invoice
  // loaded and the inspections/properties lists arrived.
  const userChangedInspectionRef = useRef(false);
  // The invoice as stored, so a printed or emailed copy always matches the record.
  const savedInvoiceRef = useRef(null);

  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    const invoiceId = searchParams.get("id");
    
    const loadData = async () => {
      try {
        // Slim field selection — the dropdowns and auto-populate use only these
        // metadata columns, never the heavy inspection areas/photos JSONB.
        const [clientData, inspectionData, propertyData] = await Promise.all([
          Client.list("-created_at", null, null, ["id", "name", "email", "phone", "address", "company"]),
          Inspection.list("-created_at", null, null, [
            "id", "client_id", "property_id", "client_name", "inspection_type",
            "inspection_date", "area_sqm", "property_type", "property_address",
          ]),
          Property.list(null, null, null, ["id", "address", "property_type", "client_id", "area_sqm"]),
        ]);
        
        setClients(clientData || []);
        setInspections(inspectionData || []);
        setProperties(propertyData || []); // Set properties state
        
        if (invoiceId) {
          const existing = await Invoice.filter({ id: invoiceId });
          const invoiceData = existing?.[0];
          if (invoiceData) {
            savedInvoiceRef.current = invoiceData;
            setInvoice(invoiceData);
            setIsLocked(invoiceData.status === "paid");
          } else {
            toast.error("Invoice not found");
            navigate(createPageUrl("Invoices"));
            return;
          }
        } else {
          // New invoice - updated initial values
          setInvoice({
            invoice_number: `INV-${Date.now()}`,
            client_id: "",
            inspection_id: "",
            issue_date: localDateString(),
            due_date: localDateString(addDays(new Date(), 30)),
            status: "draft",
            items: [],
            subtotal: 0,
            tax_rate: 5,
            tax_amount: 0,
            total: 0,
            notes: "",
            payment_terms: "Payment due upon receipt."
          });
        }
      } catch (error) {
        console.error("Error loading data:", error);
        toast.error("Failed to load data");
      } finally {
        setIsLoading(false);
      }
    };
    
    loadData();
  }, [location.search, navigate]);

  // Auto-populate line items + client from the linked inspection. The deps
  // list is *not* the whole `invoice` object — that caused a feedback loop
  // because each setInvoice call produced a new reference and re-ran the effect.
  useEffect(() => {
    if (!invoice || !inspections.length) return;
    // Only auto-populate for a new invoice or after the user actively changes
    // the inspection selection. An existing invoice must display its stored
    // line items exactly as persisted — never rebuilt from current rates.
    if (invoice.id && !userChangedInspectionRef.current) return;

    const selectedInspection = invoice.inspection_id
      ? inspections.find(i => i.id === invoice.inspection_id)
      : null;
    const linkedProperty = selectedInspection?.property_id
      ? properties.find(p => p.id === selectedInspection.property_id)
      : null;

    let newClientId = invoice.client_id;
    let newLineItems = invoice.items || [];
    let didAutoPopulate = false;

    if (selectedInspection) {
      newClientId = selectedInspection.client_id || invoice.client_id;
      const inspectionArea = Number(selectedInspection.area_sqm);
      const propertyArea = Number(linkedProperty?.area_sqm);
      const areaSqm = Number.isFinite(inspectionArea) && inspectionArea > 0
        ? inspectionArea
        : (Number.isFinite(propertyArea) && propertyArea > 0 ? propertyArea : 0);
      const propertyType = linkedProperty?.property_type || selectedInspection.property_type;
      const pricePerSqm = RATE_PER_SQM[propertyType] || 0;
      const address = linkedProperty?.address || selectedInspection.property_address;

      if (areaSqm > 0 && pricePerSqm > 0 && address) {
        const subtotal = areaSqm * pricePerSqm;
        newLineItems = [{
          description: `Inspection services for ${formatPropertyType(propertyType)} at ${address} (${areaSqm} m² @ ${pricePerSqm.toFixed(3)} OMR/m²)`,
          quantity: areaSqm,
          rate: pricePerSqm,
          amount: subtotal,
        }];
        didAutoPopulate = true;
      } else {
        newLineItems = [];
      }
    } else {
      // No inspection linked — leave any user-entered items alone on an
      // existing invoice. For a brand-new invoice that lost its inspection
      // link, clear the previously auto-filled rows.
      if (newLineItems.length > 0 && !invoice.id) {
        newLineItems = [];
      }
    }

    // Compare via stable scalars — id-based for items — so we don't spin on
    // floating-point round-trip differences.
    const itemsKey = (items) => (items || [])
      .map(i => `${i.description}|${i.quantity}|${i.rate}|${i.amount}`)
      .join('||');

    const clientChanged = invoice.client_id !== newClientId;
    const lineItemsChanged = itemsKey(invoice.items) !== itemsKey(newLineItems);

    if (!clientChanged && !lineItemsChanged) {
      return;
    }

    setInvoice(prev => ({
      ...prev,
      client_id: newClientId,
      items: newLineItems,
    }));

    if (didAutoPopulate && lineItemsChanged) {
      toast.success("Invoice details populated from inspection.");
    }
    // Depend on the specific scalars that should drive recompute, not the
    // whole `invoice` object — that's what caused the loop.
  }, [invoice?.inspection_id, inspections, properties]);

  // Recompute totals live from the items array (subtotal = Σ quantity × rate,
  // tax = subtotal × tax_rate, total = subtotal + tax). Epsilon-compare before
  // writing so floating-point round-trips don't cause a render loop. Skipped
  // while locked so a paid invoice's stored totals are never touched.
  useEffect(() => {
    if (!invoice || isLocked) return;

    const newSubtotal = (invoice.items || []).reduce(
      (sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.rate) || 0),
      0
    );
    const newTaxAmount = newSubtotal * ((Number(invoice.tax_rate) || 0) / 100);
    const newTotal = newSubtotal + newTaxAmount;

    const subtotalChanged = Math.abs((Number(invoice.subtotal) || 0) - newSubtotal) > 1e-6;
    const taxAmountChanged = Math.abs((Number(invoice.tax_amount) || 0) - newTaxAmount) > 1e-6;
    const totalChanged = Math.abs((Number(invoice.total) || 0) - newTotal) > 1e-6;

    if (!subtotalChanged && !taxAmountChanged && !totalChanged) {
      return;
    }

    setInvoice(prev => ({
      ...prev,
      subtotal: newSubtotal,
      tax_amount: newTaxAmount,
      total: newTotal,
    }));
  }, [invoice?.items, invoice?.tax_rate, isLocked]);


  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!invoice || isLocked) return;

    if (!invoice.client_id) {
      toast.error("Please select a client.");
      return;
    }
    if (invoice.items.length === 0) {
        toast.error("Please add at least one line item to the invoice.");
        return;
    }
    const hasBillableItem = (invoice.items || []).some(
      item => (Number(item.quantity) || 0) * (Number(item.rate) || 0) > 0
    );
    if (!hasBillableItem) {
        toast.error("Please add at least one line item with an amount greater than zero.");
        return;
    }
    const taxRate = Number(invoice.tax_rate);
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
        toast.error("Tax rate must be between 0 and 100.");
        return;
    }
    if (invoice.total <= 0) {
        toast.error("Total amount must be greater than zero.");
        return;
    }

    setIsSaving(true);
    try {
      // Normalize empty UUID strings to null — Postgres rejects "" as uuid.
      // Coerce item numbers back from input strings before persisting.
      const payload = {
        ...invoice,
        inspection_id: invoice.inspection_id || null,
        client_id: invoice.client_id || null,
        tax_rate: taxRate,
        items: (invoice.items || []).map(item => ({
          ...item,
          quantity: Number(item.quantity) || 0,
          rate: Number(item.rate) || 0,
          amount: (Number(item.quantity) || 0) * (Number(item.rate) || 0),
        })),
      };
      if (invoice.id) {
        await Invoice.update(invoice.id, payload);
      } else {
        await Invoice.create(payload);
      }
      toast.success("Invoice saved successfully");
      navigate(createPageUrl("Invoices"));
    } catch (error) {
      console.error("Error saving invoice:", error);
      toast.error(error?.message || "Failed to save invoice");
    } finally {
      setIsSaving(false);
    }
  };

  const handleFieldChange = (field, value) => {
    setInvoice(prev => ({ ...prev, [field]: value }));
  };

  const handleItemChange = (index, field, value) => {
    setInvoice(prev => {
      const items = [...(prev.items || [])];
      const item = { ...items[index], [field]: value };
      item.amount = (Number(item.quantity) || 0) * (Number(item.rate) || 0);
      items[index] = item;
      return { ...prev, items };
    });
  };

  const handleAddItem = () => {
    setInvoice(prev => ({
      ...prev,
      items: [...(prev.items || []), { description: "", quantity: 1, rate: 0, amount: 0 }],
    }));
  };

  const handleRemoveItem = (index) => {
    setInvoice(prev => ({
      ...prev,
      items: (prev.items || []).filter((_, i) => i !== index),
    }));
  };

  // Printing and emailing use the stored invoice, so unsaved edits block both.
  const getSavedInvoice = () => {
    const saved = savedInvoiceRef.current;
    if (!saved) return null;
    const isEdited = PRINTED_FIELDS.some(
      (field) => JSON.stringify(saved[field] ?? "") !== JSON.stringify(invoice[field] ?? "")
    );
    if (isEdited) {
      toast.error("Save your changes first, then print or email the invoice.");
      return null;
    }
    return saved;
  };

  const handlePrint = () => {
    const saved = getSavedInvoice();
    if (!saved) return;
    // Opened inside the click handler so phone pop-up blockers allow it.
    const win = window.open("", "_blank");
    if (!win) {
      toast.error("Please allow pop-ups for this site, then tap Print again.");
      return;
    }
    win.document.open();
    win.document.write(buildInvoiceHTML(saved, clients.find((c) => c.id === saved.client_id)));
    win.document.close();
  };

  const handleEmail = () => {
    const saved = getSavedInvoice();
    if (!saved) return;
    const client = clients.find((c) => c.id === saved.client_id);
    if (!client?.email) {
      toast.error("This client has no email address. Add one on the Clients page.");
      return;
    }
    const subject = `Invoice ${saved.invoice_number} from Wasla Property Solutions`;
    const body = [
      `Dear ${client.name},`,
      "",
      `Please find invoice ${saved.invoice_number} for ${(Number(saved.total) || 0).toFixed(3)} OMR, due ${String(saved.due_date || "").slice(0, 10)}.`,
      "",
      "Kind regards,",
      "Wasla Property Solutions",
    ].join("\r\n");
    window.location.href = `mailto:${encodeURIComponent(client.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    toast.info("Attach the invoice PDF before sending. Use Print / Save PDF to create it.");
  };

  const handleStatusChange = (value) => {
    // Moving a paid invoice off "paid" unlocks editing — confirm first.
    if (isLocked && value !== "paid") {
      setPendingStatus(value);
      return;
    }
    handleFieldChange("status", value);
  };

  const handleConfirmUnlock = () => {
    if (pendingStatus) {
      setInvoice(prev => ({ ...prev, status: pendingStatus }));
      setIsLocked(false);
    }
    setPendingStatus(null);
  };

  if (isLoading) {
    return <div className="p-8 text-center">Loading...</div>;
  }

  if (!invoice) {
    return <div className="p-8 text-center">No invoice data</div>;
  }

  const secondaryActions = (
    <>
      {invoice.id && (
        <>
          <Button type="button" variant="outline" onClick={handlePrint}>
            <Printer className="h-4 w-4" /> Print / Save PDF
          </Button>
          <Button type="button" variant="outline" onClick={handleEmail} className="md:mr-auto">
            <Mail className="h-4 w-4" /> Email Client
          </Button>
        </>
      )}
      <Button type="button" variant="outline" onClick={() => navigate(createPageUrl("Invoices"))}>
        Cancel
      </Button>
    </>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <Button variant="outline" onClick={() => navigate(createPageUrl("Invoices"))} className="order-1 sm:order-2">
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to Invoices
        </Button>
        <h1 className="text-2xl font-bold text-foreground order-2 sm:order-1">{invoice.id ? "Edit Invoice" : "New Invoice"}</h1>
      </div>

      <Card>
        <CardHeader className="p-4 sm:p-6">
          <CardTitle className="text-foreground">Invoice Details</CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0 sm:p-6 sm:pt-0">
          <form onSubmit={handleSubmit} className="space-y-6">
            {isLocked && (
              <div className="rounded-md border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
                This invoice is paid and locked. Change its status to unlock and edit it.
              </div>
            )}
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6 [&>*]:min-w-0">
              <div className="space-y-2">
                <Label htmlFor="invoice_number">Invoice Number</Label>
                <Input
                  id="invoice_number"
                  value={invoice.invoice_number}
                  onChange={(e) => handleFieldChange("invoice_number", e.target.value)}
                  required
                  disabled={isLocked}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="inspection_id">Link to Inspection (Optional)</Label>
                <Select value={invoice.inspection_id || "none"} disabled={isLocked} onValueChange={(value) => { userChangedInspectionRef.current = true; handleFieldChange("inspection_id", value === "none" ? "" : value); }}>
                  <SelectTrigger id="inspection_id">
                    <SelectValue placeholder="Select inspection" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {inspections.map(insp => (
                      <SelectItem key={insp.id} value={insp.id}>
                        {insp.client_name || 'N/A'} - {insp.inspection_type?.replace(/_/g, ' ') || 'N/A'} ({insp.inspection_date ? format(new Date(insp.inspection_date), "MMM d, yyyy") : 'No date'})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="client_id">Client</Label>
                <Select value={invoice.client_id} disabled={isLocked} onValueChange={(value) => handleFieldChange("client_id", value)}>
                  <SelectTrigger id="client_id">
                    <SelectValue placeholder="Select client" />
                  </SelectTrigger>
                  <SelectContent>
                    {clients.map(client => (
                      <SelectItem key={client.id} value={client.id}>{client.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="issue_date">Issue Date</Label>
                <Input 
                  id="issue_date"
                  type="date"
                  value={invoice.issue_date?.split('T')[0]} // Ensure date-only format
                  onChange={(e) => handleFieldChange("issue_date", e.target.value)}
                  required
                  disabled={isLocked}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="due_date">Due Date</Label>
                <Input 
                  id="due_date"
                  type="date"
                  value={invoice.due_date?.split('T')[0]} // Ensure date-only format
                  onChange={(e) => handleFieldChange("due_date", e.target.value)}
                  required
                  disabled={isLocked}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="status">Status</Label>
                <Select value={invoice.status} onValueChange={handleStatusChange}>
                  <SelectTrigger id="status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="draft">Draft</SelectItem>
                    <SelectItem value="sent">Sent</SelectItem>
                    <SelectItem value="paid">Paid</SelectItem>
                    <SelectItem value="cancelled">Cancelled</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="tax_rate">Tax Rate (%)</Label>
                <Input
                  id="tax_rate"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max="100"
                  step="0.01"
                  value={invoice.tax_rate ?? ""}
                  onChange={(e) => handleFieldChange("tax_rate", e.target.value)}
                  disabled={isLocked}
                />
                <p className="text-base sm:text-xs text-muted-foreground">Enter 0 if VAT doesn&apos;t apply.</p>
              </div>
            </div>
            
            <div className="border rounded-lg p-3 sm:p-4 space-y-4">
                <h3 className="font-semibold text-foreground">Billing Details</h3>
                {invoice.items?.map((item, index) => (
                    <div key={index} className="grid grid-cols-2 items-end gap-3 border-b pb-4 sm:flex sm:flex-wrap sm:gap-4 sm:border-b-0 sm:pb-0">
                        <div className="col-span-2 flex-grow space-y-1 min-w-[150px]">
                            <Label htmlFor={`item_description_${index}`} className="text-sm">Description</Label>
                            <Input
                                id={`item_description_${index}`}
                                value={item.description}
                                onChange={(e) => handleItemChange(index, "description", e.target.value)}
                                disabled={isLocked}
                            />
                        </div>
                        <div className="space-y-1 sm:w-24">
                            <Label htmlFor={`item_quantity_${index}`} className="text-sm">Quantity</Label>
                            <Input
                                id={`item_quantity_${index}`}
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="any"
                                value={item.quantity}
                                onChange={(e) => handleItemChange(index, "quantity", e.target.value)}
                                disabled={isLocked}
                            />
                        </div>
                        <div className="space-y-1 sm:w-28">
                            <Label htmlFor={`item_rate_${index}`} className="text-sm">Unit Price (OMR)</Label>
                            <Input
                                id={`item_rate_${index}`}
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="0.001"
                                value={item.rate}
                                onChange={(e) => handleItemChange(index, "rate", e.target.value)}
                                disabled={isLocked}
                            />
                        </div>
                        <div className="space-y-1 sm:w-32">
                            <Label className="text-sm">Amount (OMR)</Label>
                            <Input type="number" value={(Number(item.amount) || 0).toFixed(3)} disabled />
                        </div>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => handleRemoveItem(index)}
                            disabled={isLocked}
                            aria-label={`Remove item ${index + 1}`}
                            className="justify-self-end text-destructive hover:text-destructive/80"
                        >
                            <Trash2 className="h-4 w-4" />
                        </Button>
                    </div>
                ))}
                {invoice.items?.length === 0 && (() => {
                  if (!invoice.inspection_id) {
                    return <p className="text-sm text-muted-foreground text-center py-4">Select an inspection to auto-fill or add items manually.</p>;
                  }
                  const insp = inspections.find(i => i.id === invoice.inspection_id);
                  const prop = insp ? properties.find(p => p.id === insp.property_id) : null;
                  const area = Number(insp?.area_sqm) || Number(prop?.area_sqm) || 0;
                  const type = prop?.property_type || insp?.property_type;
                  const knownType = type && Object.prototype.hasOwnProperty.call(RATE_PER_SQM, type);
                  let reason = "";
                  if (!prop) reason = "The linked inspection has no property attached.";
                  else if (area <= 0) reason = "Set a Property Area (m²) on the inspection or the property to auto-calculate.";
                  else if (!knownType) reason = `No rate is configured for property type "${type}".`;
                  return (
                    <p className="text-sm text-amber-700 dark:text-amber-400 text-center py-4">
                      Couldn’t auto-calculate. {reason} You can also add items manually.
                    </p>
                  );
                })()}

                <Button type="button" variant="outline" onClick={handleAddItem} disabled={isLocked} className="w-full sm:w-auto">
                    <Plus className="mr-2 h-4 w-4" /> Add item
                </Button>

                <div className="grid grid-cols-[1fr_auto] sm:grid-cols-3 gap-4 pt-4 border-t">
                    <div className="col-span-1 hidden sm:block"></div>
                    <div className="col-span-1 text-right space-y-2">
                        <p>Subtotal:</p>
                        <p>Tax ({Number(invoice.tax_rate) || 0}%):</p>
                        <p className="font-bold">Total:</p>
                    </div>
                    <div className="col-span-1 space-y-2 whitespace-nowrap text-end tabular-nums sm:text-start">
                        <p>{(Number(invoice.subtotal) || 0).toFixed(3)} OMR</p>
                        <p>{(Number(invoice.tax_amount) || 0).toFixed(3)} OMR</p>
                        <p className="font-bold">{(Number(invoice.total) || 0).toFixed(3)} OMR</p>
                    </div>
                </div>
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="notes">Notes</Label>
              <Textarea
                id="notes"
                value={invoice.notes || ""}
                onChange={(e) => handleFieldChange("notes", e.target.value)}
                rows={3}
                disabled={isLocked}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="payment_terms">Payment Terms</Label>
              <Input
                id="payment_terms"
                value={invoice.payment_terms || ""}
                onChange={(e) => handleFieldChange("payment_terms", e.target.value)}
                disabled={isLocked}
              />
            </div>

            {isMobile && <div className="flex flex-col gap-3">{secondaryActions}</div>}

            {/* On phones the total and Save stay in reach above the tab bar. */}
            {(!isMobile || !isLocked) && (
              <div className="sticky bottom-[var(--tab-bar-height)] z-30 -mx-4 !-mb-4 flex items-center justify-between gap-3 rounded-b-xl border-t border-border bg-card px-4 py-2.5 sm:-mx-6 sm:!-mb-6 sm:px-6 md:static md:mx-0 md:!mb-0 md:justify-end md:rounded-none md:border-0 md:p-0">
                {isMobile ? (
                  <p className="min-w-0 text-sm text-muted-foreground">
                    Total (OMR)
                    <span className="block text-base font-semibold tabular-nums text-foreground">
                      {(Number(invoice.total) || 0).toFixed(3)}
                    </span>
                  </p>
                ) : (
                  secondaryActions
                )}
                {!isLocked && (
                  <Button type="submit" disabled={isSaving} className="flex-shrink-0">
                    <Save className="h-4 w-4" />
                    {isSaving ? "Saving..." : "Save Invoice"}
                  </Button>
                )}
              </div>
            )}
          </form>
        </CardContent>
      </Card>

      {/* Unlock Confirmation */}
      <AlertDialog open={!!pendingStatus} onOpenChange={() => setPendingStatus(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unlock Paid Invoice</AlertDialogTitle>
            <AlertDialogDescription>This invoice is marked as paid. Changing its status will unlock it for editing. Are you sure you want to continue?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmUnlock}>Change Status</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
