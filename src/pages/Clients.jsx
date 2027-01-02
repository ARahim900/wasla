import React, { useState, useRef, useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Client, Inspection, Invoice, Property, PermissionError } from "@/api/entities";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Plus, Search, Users, Mail, Phone, MapPin, Eye, Trash2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import ClientForm from "../components/forms/ClientForm";
import ClientDetailView from "../components/clients/ClientDetailView";
import Pagination from "../components/ui/Pagination";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { toast } from "sonner";

const ITEMS_PER_PAGE = 8;

export default function Clients() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [selectedClient, setSelectedClient] = useState(null);
  const [editingClient, setEditingClient] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingClient, setDeletingClient] = useState(null);
  const deleteRequestRef = useRef(null);
  const [linkedCounts, setLinkedCounts] = useState({ properties: 0, inspections: 0 });

  // React Query caches these across navigations (no refetch storm on every
  // visit) and dedupes the shared 'clients'/'properties' keys with other pages.
  const {
    data: clients = [],
    isLoading,
    isError: clientsError,
  } = useQuery({
    queryKey: ["clients", "list"],
    queryFn: () => Client.list("name"),
  });

  // Only client_id is needed to tally properties-per-client.
  const { data: properties = [], isError: propsError } = useQuery({
    queryKey: ["properties", "clientCounts"],
    queryFn: () => Property.list(null, null, null, ["id", "client_id"]),
  });

  useEffect(() => {
    if (clientsError) toast.error("Could not load clients. Check your connection and try again.");
    if (propsError) toast.error("Could not load properties. Check your connection and try again.");
  }, [clientsError, propsError]);

  // Single pass over properties (O(n)) instead of a per-client filter (O(n·m)).
  const propertyCounts = useMemo(() => {
    const counts = {};
    for (const prop of properties) {
      if (prop.client_id) counts[prop.client_id] = (counts[prop.client_id] || 0) + 1;
    }
    return counts;
  }, [properties]);

  const filteredClients = useMemo(() => {
    const needle = searchTerm.trim().toLowerCase();
    if (!needle) return clients;
    return clients.filter((client) =>
      (client.name ?? "").toLowerCase().includes(needle) ||
      (client.email ?? "").toLowerCase().includes(needle) ||
      (client.company ?? "").toLowerCase().includes(needle) ||
      (client.phone ?? "").toLowerCase().includes(needle)
    );
  }, [clients, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredClients.length / ITEMS_PER_PAGE));
  const paginatedClients = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredClients.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredClients, currentPage]);

  // Keep the current page in range as the filtered set shrinks (search/delete).
  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const refreshClients = () => queryClient.invalidateQueries({ queryKey: ["clients"] });

  const handleAddNew = () => {
    setEditingClient(null);
    setIsFormOpen(true);
  };

  const handleView = (client) => {
    setSelectedClient(client);
    setIsDetailOpen(true);
  };

  const handleEditFromDetail = () => {
    setEditingClient(selectedClient);
    setIsDetailOpen(false);
    setIsFormOpen(true);
  };

  const closeForm = () => {
    setIsFormOpen(false);
    setEditingClient(null);
  };

  const closeDetail = () => {
    setIsDetailOpen(false);
    setSelectedClient(null);
  };

  const handleSubmit = async (clientData) => {
    setIsSaving(true);
    try {
      if (editingClient) {
        await Client.update(editingClient.id, clientData);
        toast.success("Client updated successfully.");
      } else {
        await Client.create(clientData);
        toast.success("Client created successfully.");
      }
      refreshClients();
      closeForm();

      // Refresh detail view if it's open
      if (selectedClient && editingClient?.id === selectedClient.id) {
        const updated = await Client.filter({ id: selectedClient.id });
        setSelectedClient(updated[0]);
      }
    } catch (error) {
      console.error("Error saving client:", error);
      toast.error(error instanceof PermissionError ? error.message : "Failed to save client.");
    } finally {
      setIsSaving(false);
    }
  };

  // Invoices only store the client's id, so deleting a billed client would leave
  // them as "Unknown Client". Those clients are kept.
  const handleAskDelete = async (client) => {
    deleteRequestRef.current = client.id;
    try {
      const query = { client_id: client.id };
      const [invoices, inspections, properties] = await Promise.all([
        Invoice.count(query), Inspection.count(query), Property.count(query),
      ]);
      // Another client was chosen while this one was being checked.
      if (deleteRequestRef.current !== client.id) return;
      if (invoices > 0) {
        toast.error(`${client.name} has ${invoices} invoice${invoices === 1 ? "" : "s"} and can't be deleted, because the invoices would lose their client.`);
        return;
      }
      setLinkedCounts({ properties, inspections });
      setDeletingClient(client);
    } catch (error) {
      console.error("Error checking client records:", error);
      toast.error("Could not check this client's records. Please try again.");
    }
  };

  const handleDelete = async () => {
    if (!deletingClient) return;
    try {
      await Client.delete(deletingClient.id);
      toast.success("Client deleted successfully.");
      
      // Close detail view if deleting the viewed client
      if (selectedClient?.id === deletingClient.id) {
        closeDetail();
      }

      refreshClients();
    } catch (error) {
      console.error("Error deleting client:", error);
      toast.error(error instanceof PermissionError ? error.message : "Failed to delete client.");
    } finally {
      setDeletingClient(null);
    }
  };

  return (
    <div className="space-y-6 lg:space-y-8">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-foreground tracking-tight">Clients</h1>
          <p className="text-sm md:text-base text-muted-foreground mt-1">Manage your client database and their properties.</p>
        </div>
        <Button onClick={handleAddNew} className="w-full md:w-auto min-h-[44px]">
          <Plus className="w-4 h-4 me-2" />
          Add New Client
        </Button>
      </div>

      <div className="relative w-full sm:max-w-sm">
        <Search className="absolute start-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input placeholder="Search clients..." value={searchTerm} onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }} className="ps-10" />
      </div>

      <div className="grid grid-cols-1 gap-4 md:gap-6">
        {isLoading ? (
          Array.from({ length: 3 }).map((_, i) => <Card key={i} className="animate-pulse h-48 bg-muted" />)
        ) : (
          <AnimatePresence>
            {filteredClients.length > 0 ? (
              paginatedClients.map((client) => (
                <motion.div key={client.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20, transition: { duration: 0.2 } }}>
                  <Card className="transition-colors overflow-hidden rounded-xl">
                    <CardHeader className="p-4 flex flex-row justify-between items-start gap-2 space-y-0 sm:gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-3">
                          <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-accent text-muted-foreground flex-shrink-0">
                            <Users className="w-5 h-5" />
                          </span>
                          <CardTitle className="text-foreground text-base leading-snug line-clamp-2 break-words sm:line-clamp-none sm:truncate">{client.name}</CardTitle>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 mt-2 sm:ms-11">
                          {client.company && <Badge variant="secondary">{client.company}</Badge>}
                          <Badge variant="outline">Properties: {propertyCounts[client.id] || 0}</Badge>
                        </div>
                      </div>

                      <div className="flex gap-1 flex-shrink-0">
                        <Button variant="outline" size="icon" onClick={() => handleView(client)} aria-label={`View ${client.name}`}>
                          <Eye className="w-4 h-4" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => handleAskDelete(client)} aria-label={`Delete ${client.name}`} className="text-destructive hover:text-destructive/80">
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </CardHeader>

                    <CardContent className="p-4 pt-0 space-y-2">
                      <div className="grid grid-cols-1 gap-y-2 text-sm">
                        <div className="flex items-center gap-2 text-muted-foreground min-w-0">
                          <Mail className="w-4 h-4 flex-shrink-0" />
                          <span className="truncate">{client.email || 'No email'}</span>
                        </div>
                        {client.phone && (
                          <div className="flex items-center gap-2 text-muted-foreground min-w-0">
                            <Phone className="w-4 h-4 flex-shrink-0" />
                            <span className="truncate">{client.phone}</span>
                          </div>
                        )}
                        {client.address && (
                          <div className="flex items-center gap-2 text-muted-foreground min-w-0">
                            <MapPin className="w-4 h-4 flex-shrink-0" />
                            <span className="truncate">{client.address}</span>
                          </div>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                </motion.div>
              ))
            ) : (
              <div className="text-center py-16">
                <Users className="w-16 h-16 mx-auto text-muted-foreground/50 mb-4" />
                <h2 className="text-xl font-medium text-foreground mb-2">No clients found</h2>
                <p className="text-muted-foreground mb-4">{searchTerm ? "Try adjusting your search terms." : "Get started by adding your first client."}</p>
                {!searchTerm && <Button onClick={handleAddNew} className="min-h-[44px]"><Plus className="w-4 h-4 me-2" />Add First Client</Button>}
              </div>
            )}
          </AnimatePresence>
        )}
      </div>

      {!isLoading && totalPages > 1 && (
        <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} />
      )}

      {/* Detail View Dialog */}
      <Dialog open={isDetailOpen} onOpenChange={setIsDetailOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] supports-[height:100dvh]:max-h-[90dvh] overflow-y-auto">
          <DialogTitle className="sr-only">Client details</DialogTitle>
          <ClientDetailView client={selectedClient} onEdit={handleEditFromDetail} />
        </DialogContent>
      </Dialog>

      {/* Form Dialog */}
      <Dialog open={isFormOpen} onOpenChange={setIsFormOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] supports-[height:100dvh]:max-h-[90dvh] overflow-y-auto" onCloseAutoFocus={() => setEditingClient(null)}>
          <DialogTitle className="sr-only">{editingClient ? "Edit client" : "Add client"}</DialogTitle>
          <ClientForm client={editingClient} onSubmit={handleSubmit} onCancel={closeForm} isLoading={isSaving} />
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deletingClient} onOpenChange={() => setDeletingClient(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Client</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete {deletingClient?.name}? This action cannot be undone.
              {(linkedCounts.properties > 0 || linkedCounts.inspections > 0) &&
                ` Linked properties (${linkedCounts.properties}) and inspections (${linkedCounts.inspections}) are kept, but will no longer be linked to a client.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive hover:bg-destructive/90 text-destructive-foreground">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}