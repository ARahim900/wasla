
import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isPhoneNumber, PHONE_MESSAGE } from "@/lib/phone";
import { User, Mail, Phone, MapPin, Building2, FileText } from "lucide-react";

// Sub-component to reduce repetition in the form
const FormField = ({ id, label, icon: Icon, error, value, onChange, required, type = "text", placeholder }) => (
  <div className="space-y-2">
    <Label htmlFor={id} className="text-foreground font-medium">
      {label} {required && '*'}
    </Label>
    <div className="relative">
      <Icon className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
      <Input
        id={id}
        name={id}
        type={type}
        value={value}
        onChange={onChange}
        className={`ps-10 text-base min-h-[44px] ${error ? "border-destructive focus-visible:ring-destructive" : ""}`}
        placeholder={placeholder}
        required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
      />
    </div>
    {error && (
      <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
        {error}
      </p>
    )}
  </div>
);

// Define initialClientState outside the component to ensure it's a stable reference
// and does not cause unnecessary re-renders or React Hook dependency warnings
const initialClientState = {
  name: "", email: "", phone: "", address: "", company: "", notes: ""
};

export default function ClientForm({ client, onSubmit, onCancel, isLoading }) {
  const [formData, setFormData] = useState(client || initialClientState);
  const [errors, setErrors] = useState({});

  const validate = () => {
    const next = {};
    if (!formData.name?.trim()) next.name = "Full name is required.";
    // Email is optional (matches schema and the inspection find-or-create flow);
    // only enforce a format check when the user actually typed something.
    if (formData.email?.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(formData.email)) {
      next.email = "Enter a valid email.";
    }
    // An unchanged number from an older record never blocks the save.
    const phone = formData.phone?.trim();
    if (phone && phone !== client?.phone?.trim() && !isPhoneNumber(phone)) {
      next.phone = PHONE_MESSAGE;
    }
    return next;
  };

  // Effect to update form if the client prop changes
  // The 'client' prop is correctly identified as a dependency.
  // 'initialClientState' is a stable, module-scoped constant, so it does not
  // need to be included in the dependency array.
  useEffect(() => {
    setFormData(client || initialClientState);
    setErrors({});
  }, [client]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors(prev => {
        const { [name]: _omit, ...rest } = prev;
        return rest;
      });
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length) return;
    onSubmit(formData);
  };

  return (
    <Card className="border-0 bg-transparent sm:border sm:bg-card">
      <CardHeader className="p-0 pb-5 pe-10 pt-1 sm:p-6">
        <CardTitle className="flex items-center gap-2 text-foreground">
          <User className="w-5 h-5" />
          {client ? 'Edit Client' : 'Add New Client'}
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0 sm:p-6 sm:pt-0">
        <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-6">
          <div className="grid md:grid-cols-2 gap-4 sm:gap-6">
            <FormField id="name" label="Full Name" icon={User} value={formData.name} onChange={handleChange} placeholder="Enter client's full name" required error={errors.name} />
            <FormField id="email" label="Email Address" icon={Mail} type="email" value={formData.email} onChange={handleChange} placeholder="client@example.com" error={errors.email} />
            <FormField id="phone" label="Phone Number" icon={Phone} type="tel" value={formData.phone} onChange={handleChange} placeholder="+968 9123 4567" error={errors.phone} />
            <FormField id="company" label="Company" icon={Building2} value={formData.company} onChange={handleChange} placeholder="Company name" />
          </div>
          <FormField id="address" label="Address" icon={MapPin} value={formData.address} onChange={handleChange} placeholder="123 Main St, City, State 12345" />

          <div className="space-y-2">
            <Label htmlFor="notes" className="text-foreground font-medium">Notes</Label>
            <div className="relative">
              <FileText className="absolute start-3 top-3 w-4 h-4 text-muted-foreground pointer-events-none" />
              <Textarea id="notes" name="notes" value={formData.notes} onChange={handleChange} className="ps-10 text-base min-h-[100px]" placeholder="Additional notes about the client..." />
            </div>
          </div>

          <div className="flex gap-3 pt-2 sm:justify-end sm:pt-4 [&>button]:flex-1 sm:[&>button]:flex-none">
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" disabled={isLoading}>
              {isLoading ? "Saving..." : (client ? "Update Client" : "Create Client")}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
