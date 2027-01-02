
import React, { useState, useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Inspection, Property, Client, PermissionError } from "@/api/entities";
import { DeleteFile } from "@/api/integrations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Plus, Search, ClipboardList, Calendar, User, Pencil, Trash2, Loader2, ChevronDown, Circle, ArrowUpCircle, CheckCircle2, X, Home } from "lucide-react";
import { format } from "date-fns";
import { useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { toast } from "sonner";
import Pagination from "../components/ui/Pagination";
import PDFExportButton from "../components/inspections/PDFExportButton";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { getInspectionStatusColor } from "@/lib/status";
import { motion, AnimatePresence } from "framer-motion";

const ITEMS_PER_PAGE = 5;

// List view never renders the areas/photos JSONB, so we leave those heavy
// columns on the server. The report ("View Report") re-fetches the full row by
// id, and delete fetches it on demand for photo cleanup.
const LIST_FIELDS = [
  "id", "client_id", "property_id", "client_name", "inspector_name",
  "inspection_type", "property_type", "property_address", "status",
  "inspection_date", "created_at",
];

export default function Inspections() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [currentPage, setCurrentPage] = useState(1);

  const {
    data: inspections = [],
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["inspections", "list"],
    queryFn: () => Inspection.list("-created_at", null, null, LIST_FIELDS),
  });

  // Small lookup tables for the card title / report fallback — slim columns only.
  const { data: properties = [] } = useQuery({
    queryKey: ["properties", "lookup"],
    queryFn: () => Property.list(null, null, null, ["id", "address"]),
  });
  const { data: clients = [] } = useQuery({
    queryKey: ["clients", "lookup"],
    queryFn: () => Client.list(null, null, null, ["id", "name"]),
  });

  useEffect(() => {
    if (isError) toast.error("Failed to load inspection data.");
  }, [isError]);

  const handleStatusChange = async (inspection, newStatus) => {
    const key = ["inspections", "list"];
    const previous = queryClient.getQueryData(key);
    // Optimistic update
    queryClient.setQueryData(key, (old = []) =>
      old.map(i => (i.id === inspection.id ? { ...i, status: newStatus } : i))
    );
    try {
      await Inspection.update(inspection.id, { status: newStatus });
      toast.success(`Inspection status updated to ${newStatus.replace('_', ' ')}`);
      queryClient.invalidateQueries({ queryKey: ["inspections"] });
    } catch (error) {
      // Rollback the optimistic patch, then refetch so the authoritative server
      // state replaces our snapshot (which may have missed a concurrent update).
      queryClient.setQueryData(key, previous);
      queryClient.invalidateQueries({ queryKey: ["inspections"] });
      console.error("Error updating inspection status:", error);
      toast.error(error instanceof PermissionError ? error.message : "Failed to update inspection status");
    }
  };

  const handleDelete = async (inspectionId) => {
    if (!confirm("Are you sure you want to delete this inspection?")) return;

    try {
      // The list row is slim (no photos), so fetch the full record to clean up
      // its storage files before deleting. Let a failed load abort the whole
      // operation (via the outer catch) rather than deleting the row and
      // silently orphaning every photo.
      const inspection = await Inspection.get(inspectionId);
      // Delete the record first: if that is refused or fails, its photos must stay.
      await Inspection.delete(inspectionId);
      let photoFailures = 0;
      if (inspection) {
        const photoRefs = [];
        const pushRef = (p) => { if (p?.url) photoRefs.push({ url: p.url, path: p.path }); };
        (inspection.areas || []).forEach(area => {
          (area.items || []).forEach(item => (item.photos || []).forEach(pushRef));
        });
        (inspection.photos || []).forEach(pushRef);

        if (photoRefs.length > 0) {
          const results = await Promise.allSettled(photoRefs.map(ref => DeleteFile(ref)));
          photoFailures = results.filter(r => r.status === 'rejected').length;
        }
      }

      if (photoFailures > 0) {
        toast.warning(`Inspection deleted, but ${photoFailures} photo${photoFailures > 1 ? 's' : ''} could not be removed from storage.`);
      } else {
        toast.success("Inspection deleted successfully");
      }
      queryClient.invalidateQueries({ queryKey: ["inspections"] });
    } catch (error) {
      console.error("Error deleting inspection:", error);
      toast.error(error?.message || "Failed to delete inspection");
    }
  };

  const filteredInspections = useMemo(() => {
    let filtered = inspections;
    
    const needle = searchTerm.trim().toLowerCase();
    if (needle) {
      // The card title is the linked property's address, which can be newer than
      // the copy saved on the inspection, so both are searched.
      const addressById = new Map(properties.map((p) => [p.id, p.address]));
      filtered = filtered.filter((inspection) =>
        [
          inspection?.client_name,
          addressById.get(inspection?.property_id),
          inspection?.property_address,
          inspection?.inspector_name,
          inspection?.inspection_type,
          inspection?.property_type,
        ].some((value) => (value ?? "").toLowerCase().includes(needle))
      );
    }

    if (statusFilter !== "all") {
      filtered = filtered.filter(inspection => inspection.status === statusFilter);
    }

    return filtered;
  }, [inspections, properties, searchTerm, statusFilter]);

  const paginatedInspections = useMemo(() => {
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredInspections.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [filteredInspections, currentPage]);

  const totalPages = Math.max(1, Math.ceil(filteredInspections.length / ITEMS_PER_PAGE));

  // Keep the page in range as the list shrinks (delete / filter), so deleting
  // the last row on the final page doesn't strand the user on an empty page.
  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-foreground tracking-tight">Inspections</h1>
          <p className="text-sm lg:text-base text-muted-foreground mt-1">{inspections.length} total inspections</p>
        </div>
        <Button
          onClick={() => navigate(createPageUrl("InspectionForm"))}
          className="w-full md:w-auto min-h-[44px]"
        >
          <Plus className="w-4 h-4 me-2" />
          Schedule Inspection
        </Button>
      </div>

      <div className="flex flex-col md:flex-row gap-4">
        <div className="relative flex-1 w-full sm:max-w-sm">
          <Search className="absolute start-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search client or address..."
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setCurrentPage(1); // Reset page on search
            }}
            className="ps-10"
          />
        </div>
        <div className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0 md:pb-2">
          {["all", "scheduled", "in_progress", "completed", "cancelled"].map((status) => (
            <Button
              key={status}
              variant={statusFilter === status ? "default" : "outline"}
              size="sm"
              onClick={() => {
                setStatusFilter(status);
                setCurrentPage(1); // Reset page on filter change
              }}
              className="min-w-11 flex-shrink-0 capitalize whitespace-nowrap"
            >
              {status.replace("_", " ")}
            </Button>
          ))}
        </div>
      </div>

      <div className="space-y-4">
        {isLoading ? (
          <div className="text-center py-8">
            <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary" />
            <p className="mt-2 text-muted-foreground">Loading inspections...</p>
          </div>
        ) : paginatedInspections.length > 0 ? (
          <AnimatePresence>
            {paginatedInspections.map((inspection) => {
              const client = clients.find(c => c.id === inspection.client_id);
              const property = properties.find(p => p.id === inspection.property_id);
              const titleText = property?.address || inspection.client_name || 'Inspection';
              const TitleIcon = property?.address ? Home : ClipboardList;
              const typeLabel = inspection.inspection_type
                ? `${inspection.inspection_type.replace(/_/g, ' ')} Inspection`
                : null;
              const showClientInMeta = !!property?.address && !!inspection.client_name;

              return (
                <motion.div
                  key={inspection.id}
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  transition={{ duration: 0.2 }}
                >
                  <Card className="transition-colors duration-200 overflow-hidden hover:bg-accent/40">
                <CardHeader className="p-4">
                  <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        <CardTitle className="text-foreground flex items-center gap-2 text-base font-semibold capitalize max-w-full min-w-0 sm:truncate">
                          <TitleIcon className="w-5 h-5 text-primary shrink-0" />
                          <span className="line-clamp-2 leading-snug break-words sm:line-clamp-none sm:truncate">{titleText}</span>
                        </CardTitle>

                        {typeLabel && (
                          <Badge variant="secondary" className="capitalize text-xs font-normal">
                            {typeLabel}
                          </Badge>
                        )}

                        {/* Enhanced Status Dropdown with Real-time Updates */}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              className={cn(
                                "capitalize px-3 py-1 text-xs font-medium rounded-full",
                                getInspectionStatusColor(inspection.status)
                              )}
                            >
                              {inspection.status?.replace("_", " ") || 'scheduled'}
                              <ChevronDown className="w-3 h-3 ms-1" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem 
                              onClick={() => handleStatusChange(inspection, "scheduled")}
                              className="cursor-pointer"
                            >
                              <Circle className="w-4 h-4 mr-2 text-status-info" />
                              Scheduled
                            </DropdownMenuItem>
                            <DropdownMenuItem 
                              onClick={() => handleStatusChange(inspection, "in_progress")}
                              className="cursor-pointer"
                            >
                              <ArrowUpCircle className="w-4 h-4 mr-2 text-status-warning" />
                              In Progress
                            </DropdownMenuItem>
                            <DropdownMenuItem 
                              onClick={() => handleStatusChange(inspection, "completed")}
                              className="cursor-pointer"
                            >
                              <CheckCircle2 className="w-4 h-4 mr-2 text-status-success" />
                              Completed
                            </DropdownMenuItem>
                            <DropdownMenuItem 
                              onClick={() => handleStatusChange(inspection, "cancelled")}
                              className="cursor-pointer"
                            >
                              <X className="w-4 h-4 mr-2 text-status-danger" />
                              Cancelled
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm sm:text-xs text-muted-foreground mt-2 sm:ms-7">
                        {showClientInMeta && (
                          <div className="flex items-center gap-1.5">
                            <User className="w-3 h-3" />
                            <span>{inspection.client_name}</span>
                          </div>
                        )}
                        {inspection.inspection_date && (
                          <div className="flex items-center gap-1.5">
                            <Calendar className="w-3 h-3" />
                            <span>{format(new Date(inspection.inspection_date), "MMM d, yyyy")}</span>
                          </div>
                        )}
                      </div>
                    </div>
                    
                    <div className="flex w-full items-center gap-2 sm:w-auto sm:gap-1 sm:self-center flex-shrink-0">
                      <PDFExportButton 
                        inspection={inspection} 
                        client={client} 
                        property={property}
                        variant="outline"
                        size="sm"
                        showIcon={true}
                        label="View Report"
                        className="flex-1 sm:flex-none"
                      />
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={() => navigate(createPageUrl(`InspectionForm?id=${inspection.id}`))}
                        aria-label="Edit inspection"
                        title="Edit inspection"
                      >
                        <Pencil className="w-4 h-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-destructive hover:text-destructive/80"
                        onClick={() => handleDelete(inspection.id)}
                        aria-label="Delete inspection"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                  </Card>
                </motion.div>
              );
            })}
          </AnimatePresence>
        ) : (
          <div className="text-center py-16">
            <ClipboardList className="w-16 h-16 mx-auto text-muted-foreground/50 mb-4" />
            <h2 className="text-xl font-medium text-foreground mb-2">
              {searchTerm || statusFilter !== "all" ? "No Matching Inspections" : "No Inspections Found"}
            </h2>
            <p className="text-muted-foreground mb-4 max-w-md mx-auto">
              {searchTerm || statusFilter !== "all"
                ? "Try adjusting your search terms or filters."
                : "Get started by scheduling your first property inspection."}
            </p>
            {!searchTerm && statusFilter === "all" && (
              <Button
                onClick={() => navigate(createPageUrl("InspectionForm"))}
                className="min-h-[44px]"
              >
                <Plus className="w-4 h-4 me-2" />
                Schedule First Inspection
              </Button>
            )}
          </div>
        )}
      </div>

      {totalPages > 1 && (
        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          onPageChange={setCurrentPage}
        />
      )}
    </div>
  );
}
