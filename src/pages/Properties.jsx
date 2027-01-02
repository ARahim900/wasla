import React, { useState, useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Property, Client, PermissionError } from "@/api/entities";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Plus, Search, Home, User, Edit2, Trash2, Eye } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import PropertyForm from "../components/forms/PropertyForm";
import PropertyDetailView from "../components/properties/PropertyDetailView";
import Pagination from "../components/ui/Pagination";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { toast } from "sonner";

const ITEMS_PER_PAGE = 9;

export default function Properties() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [selectedProperty, setSelectedProperty] = useState(null);
  const [editingProperty, setEditingProperty] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingProperty, setDeletingProperty] = useState(null);

  const {
    data: properties = [],
    isLoading,
    isError: propsError,
  } = useQuery({
    queryKey: ["properties", "list"],
    queryFn: () => Property.list("-created_at"),
  });

  // Only id + name needed to resolve the property's client label.
  const { data: clients = [], isError: clientsError } = useQuery({
    queryKey: ["clients", "lookup"],
    queryFn: () => Client.list(null, null, null, ["id", "name"]),
  });

  useEffect(() => {
    if (propsError) toast.error("Could not load properties. Check your connection and try again.");
    if (clientsError) toast.error("Could not load clients. Check your connection and try again.");
  }, [propsError, clientsError]);

  const refreshProperties = () => queryClient.invalidateQueries({ queryKey: ["properties"] });

  const clientsMap = useMemo(() => new Map(clients.map(c => [c.id, c.name])), [clients]);

  const filteredProperties = useMemo(() => {
    const needle = searchTerm.trim().toLowerCase();
    if (!needle) return properties;
    return properties.filter(property => {
      const address = (property.address ?? "").toLowerCase();
      const clientName = (clientsMap.get(property.client_id) ?? "").toLowerCase();
      const type = (property.property_type ?? "").toLowerCase();
      return address.includes(needle) || clientName.includes(needle) || type.includes(needle);
    });
  }, [properties, searchTerm, clientsMap]);

  const totalPages = Math.max(1, Math.ceil(filteredProperties.length / ITEMS_PER_PAGE));
  const paginatedProperties = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredProperties.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredProperties, currentPage]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const handleAddNew = () => {
    setEditingProperty(null);
    setIsFormOpen(true);
  };
  
  const handleView = (property) => {
    setSelectedProperty(property);
    setIsDetailOpen(true);
  };

  const handleEditFromDetail = () => {
    setEditingProperty(selectedProperty);
    setIsDetailOpen(false);
    setIsFormOpen(true);
  };

  const handleEdit = (property) => {
    setEditingProperty(property);
    setIsFormOpen(true);
  };

  const closeForm = () => {
    setIsFormOpen(false);
    setEditingProperty(null);
  };

  const closeDetail = () => {
    setIsDetailOpen(false);
    setSelectedProperty(null);
  };

  const handleSubmit = async (propertyData) => {
    setIsSaving(true);
    // Capture before closeForm() nulls editingProperty.
    const editedId = editingProperty?.id;
    try {
      if (editedId) {
        await Property.update(editedId, propertyData);
        toast.success("Property updated successfully.");
      } else {
        await Property.create(propertyData);
        toast.success("Property created successfully.");
      }
      refreshProperties();

      // Refresh detail view if it's open for the same property.
      if (selectedProperty && editedId === selectedProperty.id) {
        const updated = await Property.filter({ id: selectedProperty.id });
        setSelectedProperty(updated[0] || null);
      }
      closeForm();
    } catch (error) {
      console.error("Error saving property:", error);
      toast.error(error instanceof PermissionError ? error.message : `Failed to save property: ${error.message}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deletingProperty) return;
    try {
      await Property.delete(deletingProperty.id);
      toast.success("Property deleted successfully.");
      
      // Close detail view if deleting the viewed property
      if (selectedProperty?.id === deletingProperty.id) {
        closeDetail();
      }

      refreshProperties();
    } catch (error) {
      console.error("Error deleting property:", error);
      toast.error(error instanceof PermissionError ? error.message : `Failed to delete property: ${error.message}`);
    } finally {
      setDeletingProperty(null);
    }
  };

  return (
    <div className="space-y-6 lg:space-y-8">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-foreground mb-2 tracking-tight">Properties</h1>
          <p className="text-sm md:text-base text-muted-foreground">Manage all client properties and inspection history.</p>
        </div>
        <Button onClick={handleAddNew} className="w-full md:w-auto min-h-[44px]">
          <Plus className="w-4 h-4 me-2" />
          Add New Property
        </Button>
      </div>

      <div className="relative w-full sm:max-w-md">
        <Search className="absolute start-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input placeholder="Search by address or client..." value={searchTerm} onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }} className="ps-10" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
        {isLoading ? (
          Array(3).fill(0).map((_, i) => (
            <Card key={i} className="animate-pulse">
              <CardHeader className="space-y-0 p-4">
                <div className="h-4 bg-muted rounded w-3/4"></div>
                <div className="h-3 bg-muted rounded w-1/2 mt-1"></div>
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="h-3 bg-muted rounded w-2/3"></div>
              </CardContent>
            </Card>
          ))
        ) : (
          <AnimatePresence>
            {filteredProperties.length > 0 ? (
              paginatedProperties.map((property) => (
                <motion.div key={property.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}>
                  <Card className="h-full transition-colors overflow-hidden">
                    <CardHeader className="p-4 pb-3 flex flex-row justify-between items-start space-y-0">
                      <div className="flex-1 min-w-0">
                        <CardTitle className="text-foreground flex items-center gap-2 text-base">
                          <Home className="w-5 h-5 text-primary flex-shrink-0" />
                          <span className="capitalize truncate">{property.property_type}</span>
                        </CardTitle>
                        <p className="text-sm text-muted-foreground mt-1 line-clamp-2">{property.address}</p>
                      </div>
                      <div className="flex gap-1 flex-shrink-0 ms-2">
                        <Button variant="ghost" size="icon" onClick={() => handleView(property)} aria-label={`View ${property.address}`}>
                          <Eye className="w-4 h-4" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => handleEdit(property)} aria-label={`Edit ${property.address}`}>
                          <Edit2 className="w-4 h-4" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => setDeletingProperty(property)} aria-label={`Delete ${property.address}`} className="text-destructive hover:text-destructive/80">
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="p-4 pt-0">
                      <div className="flex items-center gap-2 text-sm text-foreground min-w-0">
                        <User className="w-4 h-4 flex-shrink-0" />
                        <span className="truncate">{clientsMap.get(property.client_id) || "Unassigned"}</span>
                      </div>
                    </CardContent>
                  </Card>
                </motion.div>
              ))
            ) : (
              <div className="text-center py-16 col-span-full">
                <Home className="w-16 h-16 mx-auto text-muted-foreground/50 mb-4" />
                <h2 className="text-lg font-medium text-foreground">No properties found</h2>
                <p className="text-muted-foreground mb-4">{searchTerm ? "Try adjusting your search." : "Get started by adding your first property."}</p>
                {!searchTerm && <Button onClick={handleAddNew} className="min-h-[44px]"><Plus className="w-4 h-4 me-2" />Add First Property</Button>}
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
          <DialogTitle className="sr-only">Property details</DialogTitle>
          <PropertyDetailView property={selectedProperty} onEdit={handleEditFromDetail} />
        </DialogContent>
      </Dialog>

      {/* Form Dialog */}
      <Dialog open={isFormOpen} onOpenChange={setIsFormOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] supports-[height:100dvh]:max-h-[90dvh] overflow-y-auto" onCloseAutoFocus={() => setEditingProperty(null)}>
          <DialogTitle className="sr-only">{editingProperty ? "Edit property" : "Add property"}</DialogTitle>
          <PropertyForm property={editingProperty} onSubmit={handleSubmit} onCancel={closeForm} isLoading={isSaving} />
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deletingProperty} onOpenChange={() => setDeletingProperty(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Property</AlertDialogTitle>
            <AlertDialogDescription>Are you sure you want to delete this property? This action cannot be undone.</AlertDialogDescription>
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