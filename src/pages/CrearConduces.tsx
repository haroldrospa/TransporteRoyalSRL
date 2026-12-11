import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Layout from '@/components/Layout';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { mapDbClienteToCliente } from '@/utils/mappers/clienteMappers';
import { useAuth } from '@/contexts/AuthContext';
import { fetchClientes } from '@/services/clienteService';
import { Cliente } from '@/types/cliente';
import { Conduce } from '@/types/conduces';
import { printConducesA4, printConduceLabels } from '@/utils/printConducesTemplates';
import { supabase } from '@/integrations/supabase/client';
import { mapConduceToDbConduce } from '@/utils/mappers/conduceMappers';
import { toast } from '@/hooks/use-toast';
import { isAdministrator } from '@/utils/userPermissions';
import { FileText, Printer, Plus, Trash2, CheckCircle2, ShieldAlert, ArrowLeft, Loader2, Pencil } from 'lucide-react';
import {
  AutoPhotoConduceUploader,
  PendingPhotoConduce,
  buildConduceFromMatch,
} from '@/components/crear-conduces/AutoPhotoConduceUploader';
import { inferZonaFromLocation } from '@/utils/conduceFileExtractor';
import { matchClienteFromExtracted } from '@/utils/conducePhotoExtractor';
import { clearProgressiveCache } from '@/services/conduces/progressiveFetchConduces';

const LABORATORIOS = ['Fersuaz', 'Taapharmaceutica', 'Innovacion Quimica', 'Krishpar Care Dominicana', 'LAM'];

export const CrearConduces: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const labParam = searchParams.get('lab');
  const isAdmin = useMemo(() => isAdministrator(user), [user]);
  
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [loadingClientes, setLoadingClientes] = useState(true);
  
  // Form States
  const [selectedLab, setSelectedLab] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClient, setSelectedClient] = useState<Cliente | null>(null);
  const [showDropdown, setShowDropdown] = useState(false);
  
  const [numeroConduce, setNumeroConduce] = useState('');
  const [numeroFactura, setNumeroFactura] = useState('');
  const [cantidadBultos, setCantidadBultos] = useState('1');
  const [fechaCarga, setFechaCarga] = useState(() => {
    const today = new Date();
    return today.toISOString().split('T')[0];
  });
  
  // List of conduces created in this session
  const [conducesCreados, setConducesCreados] = useState<Conduce[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  
  const [direccionEscrita, setDireccionEscrita] = useState('');
  const [isSavingAddress, setIsSavingAddress] = useState(false);

  // Edit Conduce Dialog States
  const [editingConduce, setEditingConduce] = useState<Conduce | null>(null);
  const [isEditConduceOpen, setIsEditConduceOpen] = useState(false);
  const [editNumeroConduce, setEditNumeroConduce] = useState('');
  const [editNumeroFactura, setEditNumeroFactura] = useState('');
  const [editCantidadBultos, setEditCantidadBultos] = useState('');
  const [editFechaCarga, setEditFechaCarga] = useState('');
  const [editSelectedLab, setEditSelectedLab] = useState('');
  const [editSelectedClient, setEditSelectedClient] = useState<Cliente | null>(null);
  const [editSearchQuery, setEditSearchQuery] = useState('');
  const [editShowDropdown, setEditShowDropdown] = useState(false);
  const [editDireccionEscrita, setEditDireccionEscrita] = useState('');
  const [isSavingEditAddress, setIsSavingEditAddress] = useState(false);
  
  // Create Client Dialog States
  const [isCreateClientOpen, setIsCreateClientOpen] = useState(false);
  const [newClientCode, setNewClientCode] = useState('');
  const [newClientSocial, setNewClientSocial] = useState('');
  const [newClientCity, setNewClientCity] = useState('');
  const [newClientAddress, setNewClientAddress] = useState('');
  const [newClientPhone, setNewClientPhone] = useState('');
  const [newClientZone, setNewClientZone] = useState<'Norte' | 'Sur' | 'Este'>('Norte');
  const [isCreatingClient, setIsCreatingClient] = useState(false);

  // Automatic Photo Upload States
  const [pendingPhotoItems, setPendingPhotoItems] = useState<PendingPhotoConduce[]>([]);
  const [activePendingForClientCreate, setActivePendingForClientCreate] = useState<PendingPhotoConduce | null>(null);
  const [activePendingIdInForm, setActivePendingIdInForm] = useState<string | null>(null);

  const dropdownRef = useRef<HTMLDivElement>(null);

  // Determine if laboratory is locked for non-admins
  const lockedLab = useMemo(() => {
    if (isAdmin) return null; // Admins can change laboratory freely
    if (user?.laboratorio && LABORATORIOS.includes(user.laboratorio)) {
      return user.laboratorio;
    }
    if (labParam && LABORATORIOS.includes(labParam)) {
      return labParam;
    }
    return 'Fersuaz';
  }, [user, isAdmin, labParam]);

  // Set initial laboratory
  useEffect(() => {
    if (lockedLab) {
      setSelectedLab(lockedLab);
    } else if (labParam && LABORATORIOS.includes(labParam)) {
      setSelectedLab(labParam);
    } else if (!selectedLab) {
      setSelectedLab('Fersuaz');
    }
  }, [lockedLab, labParam]);

  // Change laboratory and sync staged conduces from the previous lab
  const handleLabChange = useCallback(
    (nextLab: string) => {
      setConducesCreados((prev) => {
        if (prev.length === 0) return prev;
        const allFromPreviousLab = prev.every((c) => !c.laboratorio || c.laboratorio === selectedLab);
        if (!allFromPreviousLab) return prev;
        return prev.map((c) => ({ ...c, laboratorio: nextLab }));
      });
      setSelectedLab(nextLab);
    },
    [selectedLab]
  );

  // Check if string is a GPS coordinate format (e.g. "19.227348, -70.531705")
  const isCoordinate = (str: string): boolean => {
    if (!str) return false;
    return /^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(str);
  };

  // Determine current textual address (filtering out coordinates)
  const currentTextAddress = useMemo(() => {
    if (!selectedClient) return '';
    if (selectedClient.direccion?.trim()) return selectedClient.direccion.trim();
    if (selectedClient.ubicacion && !isCoordinate(selectedClient.ubicacion)) return selectedClient.ubicacion.trim();
    return '';
  }, [selectedClient]);

  // Sync written address when client selection changes
  useEffect(() => {
    setDireccionEscrita(currentTextAddress);
  }, [currentTextAddress]);

  // Save address update to DB
  const handleSaveAddress = async () => {
    if (!selectedClient) return;
    
    setIsSavingAddress(true);
    try {
      console.log(`Saving address for client ${selectedClient.numeroCliente}:`, direccionEscrita);
      const newAddress = direccionEscrita.trim();
      
      const { error } = await supabase
        .from('clientes')
        .update({ 
          direccion: newAddress,
          updated_at: new Date().toISOString() 
        })
        .eq('id', selectedClient.id);
        
      if (error) throw error;
      
      // Update local client states
      setSelectedClient(prev => prev ? { ...prev, direccion: newAddress } : null);
      setClientes(prev => prev.map(c => c.id === selectedClient.id ? { ...c, direccion: newAddress } : c));
      
      toast({
        title: "Dirección guardada",
        description: "La dirección del cliente ha sido actualizada en la base de datos.",
      });
    } catch (e) {
      console.error('Error updating client address:', e);
      toast({
        title: "Error al guardar dirección",
        description: (e as Error).message || "No se pudo actualizar la dirección.",
        variant: "destructive"
      });
    } finally {
      setIsSavingAddress(false);
    }
  };

  // Helper to compute the next sequential numeric client number starting from 20500
  const getNextClientNumber = useCallback((): string => {
    const START_NUMBER = 20500;
    const usedNumbers = new Set<number>();

    const registerNumber = (raw?: string | number | null) => {
      if (raw === null || raw === undefined) return;
      const clean = String(raw).trim();
      if (/^\d{1,7}$/.test(clean)) {
        const val = parseInt(clean, 10);
        if (!isNaN(val) && val >= START_NUMBER) {
          usedNumbers.add(val);
        }
      }
    };

    if (Array.isArray(clientes)) {
      clientes.forEach(c => {
        if (c) {
          registerNumber(c.numeroCliente);
          registerNumber(c.rnc);
        }
      });
    }

    if (Array.isArray(conducesCreados)) {
      conducesCreados.forEach(c => {
        if (c) {
          registerNumber(c.numeroCliente);
        }
      });
    }

    let candidate = START_NUMBER;
    while (usedNumbers.has(candidate)) {
      candidate++;
    }

    return String(candidate);
  }, [clientes, conducesCreados]);

  // Create Client Handler
  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!newClientCode.trim()) {
      toast({
        title: "Campo requerido",
        description: "El número de cliente es obligatorio.",
        variant: "destructive"
      });
      return;
    }
    if (!newClientSocial.trim()) {
      toast({
        title: "Campo requerido",
        description: "El nombre o razón social es obligatorio.",
        variant: "destructive"
      });
      return;
    }
    if (!newClientCity.trim()) {
      toast({
        title: "Campo requerido",
        description: "La ciudad es obligatoria.",
        variant: "destructive"
      });
      return;
    }
    if (!newClientAddress.trim()) {
      toast({
        title: "Campo requerido",
        description: "La dirección física es obligatoria.",
        variant: "destructive"
      });
      return;
    }

    setIsCreatingClient(true);
    try {
      const clientCodeTrim = newClientCode.trim().toUpperCase();
      if (clientes.some(c => (c.numeroCliente && c.numeroCliente.trim().toUpperCase() === clientCodeTrim) || (c.rnc && c.rnc.trim().toUpperCase() === clientCodeTrim))) {
        toast({
          title: "Número de cliente duplicado",
          description: `Ya existe un cliente con el código ${clientCodeTrim} en el sistema.`,
          variant: "destructive"
        });
        setIsCreatingClient(false);
        return;
      }

      const newClientObj = {
        rnc: clientCodeTrim,
        numero_cliente: clientCodeTrim,
        razon_social: newClientSocial.trim(),
        ciudad: newClientCity.trim().toUpperCase(),
        direccion: newClientAddress.trim(),
        ubicacion: null,
        zona: newClientZone,
        encomendado: '',
        ruta: '0', // Ruta por defecto en 0
        contacto: newClientPhone.trim()
      };

      const { data, error } = await supabase
        .from('clientes')
        .insert(newClientObj)
        .select()
        .single();

      if (error) throw error;

      if (data) {
        const createdClient = mapDbClienteToCliente(data);

        // Update local list
        const updatedClientesList = [createdClient, ...clientes];
        setClientes(updatedClientesList);

        // Si se creó desde un pendiente (foto o archivo Excel/CSV), intentar agregar ese conduce automáticamente
        const pendingPhoto = activePendingForClientCreate;
        if (pendingPhoto) {
          const numConduce = (
            pendingPhoto.extracted.numeroConduce ||
            pendingPhoto.extracted.numeroFactura ||
            ''
          ).trim();
          const alreadyExists = conducesCreados.some(c => c.numeroConduce.trim() === numConduce);

          if (numConduce && !alreadyExists) {
            const autoConduce = buildConduceFromMatch({
              extracted: pendingPhoto.extracted,
              client: createdClient,
              address: createdClient.direccion || pendingPhoto.extracted.direccion || newClientAddress.trim(),
              selectedLab,
              lockedLab,
              defaultFechaCarga: fechaCarga,
            });
            setConducesCreados(prev => [autoConduce, ...prev]);
            // Remover este pendiente y refrescar candidatos para cualquier otro pendiente del mismo cliente
            setPendingPhotoItems(prev =>
              prev
                .filter(p => p.id !== pendingPhoto.id)
                .map(p =>
                  p.reason === 'client_not_found'
                    ? { ...p, match: matchClienteFromExtracted(p.extracted, updatedClientesList) }
                    : p
                )
            );
            toast({
              title: "Cliente creado y conduce agregado",
              description: `Se registró "${createdClient.razonSocial}" y se agregó el conduce ${autoConduce.numeroConduce} al listado.`,
            });
          } else {
            // Faltaba No. Conduce: dejar cliente seleccionado y prellenar el formulario
            setSelectedClient(createdClient);
            setSearchQuery(createdClient.razonSocial);
            setNumeroConduce(numConduce);
            setNumeroFactura(pendingPhoto.extracted.numeroFactura || '');
            setCantidadBultos(String(pendingPhoto.extracted.cantidadBultos || 1));
            if (pendingPhoto.extracted.fecha) setFechaCarga(pendingPhoto.extracted.fecha);
            setActivePendingIdInForm(pendingPhoto.id);
            toast({
              title: "Cliente creado",
              description: `"${createdClient.razonSocial}" registrado. Completa el No. Conduce en el formulario para agregarlo.`,
            });
          }
          setActivePendingForClientCreate(null);
        } else {
          // Select the newly created client in the form
          setSelectedClient(createdClient);
          setSearchQuery(createdClient.razonSocial);
          
          toast({
            title: "Cliente creado",
            description: `El cliente "${createdClient.razonSocial}" (Código: ${createdClient.numeroCliente}) se ha registrado con éxito con Ruta 0.`,
          });
        }

        // Reset dialog states
        setNewClientCode('');
        setNewClientSocial('');
        setNewClientCity('');
        setNewClientAddress('');
        setNewClientPhone('');
        setNewClientZone('Norte');
        setIsCreateClientOpen(false);
      }
    } catch (error) {
      console.error('Error creating client:', error);
      toast({
        title: "Error al crear cliente",
        description: (error as Error).message || "No se pudo registrar el cliente.",
        variant: "destructive"
      });
    } finally {
      setIsCreatingClient(false);
    }
  };

  // Fetch clients on load
  useEffect(() => {
    const loadClientes = async () => {
      setLoadingClientes(true);
      try {
        const data = await fetchClientes();
        setClientes(data);
      } catch (error) {
        console.error('Error fetching clients:', error);
      } finally {
        setLoadingClientes(false);
      }
    };
    loadClientes();
  }, []);

  // Handle clicking outside the client search dropdown to close it
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Filter clients based on name/searchQuery/RNC
  const filteredClientes = useMemo(() => {
    if (!searchQuery.trim() || !Array.isArray(clientes)) return [];
    
    const query = searchQuery.toLowerCase().trim();
    return clientes.filter(c => 
      (c?.razonSocial && String(c.razonSocial).toLowerCase().includes(query)) || 
      (c?.numeroCliente && String(c.numeroCliente).toLowerCase().includes(query)) ||
      (c?.rnc && String(c.rnc).toLowerCase().includes(query))
    ).slice(0, 10); // Limit to top 10 results for performance
  }, [clientes, searchQuery]);

  // Filter clients for edit modal based on editSearchQuery
  const filteredEditClientes = useMemo(() => {
    if (!editSearchQuery.trim() || !Array.isArray(clientes)) return [];
    
    const query = editSearchQuery.toLowerCase().trim();
    return clientes.filter(c => 
      (c?.razonSocial && String(c.razonSocial).toLowerCase().includes(query)) || 
      (c?.numeroCliente && String(c.numeroCliente).toLowerCase().includes(query)) ||
      (c?.rnc && String(c.rnc).toLowerCase().includes(query))
    ).slice(0, 10);
  }, [clientes, editSearchQuery]);

  // Totals calculations
  const totalBultosCount = useMemo(() => {
    return conducesCreados.reduce((sum, item) => sum + item.cantidadBultos, 0);
  }, [conducesCreados]);

  const existingConduceNumbers = useMemo(() => {
    return new Set(conducesCreados.map(c => c.numeroConduce.trim()));
  }, [conducesCreados]);

  // Auto-add conduce coming from photo extraction
  const handleAutoAddConduce = useCallback(
    (
      conduce: Conduce,
      options?: { updateClientAddress?: { clientId: string; address: string } }
    ) => {
      setConducesCreados(prev => {
        if (prev.some(c => c.numeroConduce.trim() === conduce.numeroConduce.trim())) {
          return prev;
        }
        return [conduce, ...prev];
      });

      if (options?.updateClientAddress) {
        const { clientId, address } = options.updateClientAddress;
        supabase
          .from('clientes')
          .update({
            direccion: address,
            updated_at: new Date().toISOString(),
          })
          .eq('id', clientId)
          .then(({ error }) => {
            if (error) {
              console.error('Error auto-updating client address from photo:', error);
            } else {
              setClientes(prev =>
                prev.map(c => (c.id === clientId ? { ...c, direccion: address } : c))
              );
            }
          });
      }
    },
    []
  );

  // Pre-fill manual form from a pending photo item
  const handlePrefillManualForm = useCallback(
    (pending: PendingPhotoConduce) => {
      const { extracted, match } = pending;

      if (!lockedLab && extracted.laboratorio && LABORATORIOS.includes(extracted.laboratorio)) {
        setSelectedLab(extracted.laboratorio);
      }

      if (match.cliente) {
        setSelectedClient(match.cliente);
        setSearchQuery(match.cliente.razonSocial);
        setShowDropdown(false);
        const existingAddr =
          match.cliente.direccion?.trim() ||
          (match.cliente.ubicacion && !isCoordinate(match.cliente.ubicacion)
            ? match.cliente.ubicacion.trim()
            : '');
        setDireccionEscrita(existingAddr || extracted.direccion || '');
      } else {
        setSelectedClient(null);
        setSearchQuery(extracted.establecimiento || extracted.cliente || '');
        setShowDropdown(true);
        setDireccionEscrita(extracted.direccion || '');
      }

      setNumeroConduce(extracted.numeroConduce || extracted.numeroFactura || '');
      setNumeroFactura(extracted.numeroFactura || '');
      setCantidadBultos(String(extracted.cantidadBultos || 1));
      if (extracted.fecha) {
        setFechaCarga(extracted.fecha);
      }
      setActivePendingIdInForm(pending.id);

      toast({
        title: 'Datos cargados al formulario',
        description: 'Revisa los campos y presiona "+ Agregar Conduce".',
      });
    },
    [lockedLab]
  );

  // Open Create Client modal pre-filled from a pending photo or spreadsheet item
  const handleRequestCreateClientFromPhoto = useCallback(
    (pending: PendingPhotoConduce) => {
      const nextNum = getNextClientNumber();
      const cityVal = (pending.extracted.ciudad || '').toUpperCase();
      setNewClientCode(nextNum);
      setNewClientSocial(pending.extracted.establecimiento || pending.extracted.cliente || '');
      setNewClientCity(cityVal);
      setNewClientAddress(pending.extracted.direccion || '');
      setNewClientPhone(pending.extracted.telefono || '');
      setNewClientZone(inferZonaFromLocation(cityVal, clientes));
      setActivePendingForClientCreate(pending);
      setIsCreateClientOpen(true);
    },
    [clientes, getNextClientNumber]
  );

  // Handle adding a conduce to the list
  const handleAddConduce = (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!selectedClient) {
      toast({
        title: "Cliente no seleccionado",
        description: "Debe buscar y seleccionar un cliente de la lista.",
        variant: "destructive"
      });
      return;
    }

    const cleanedAddress = direccionEscrita.trim();
    if (!cleanedAddress) {
      toast({
        title: "Dirección requerida",
        description: "Por favor escriba la dirección física del cliente para poder crear el conduce.",
        variant: "destructive"
      });
      return;
    }
    
    if (!numeroConduce.trim()) {
      toast({
        title: "Número de Conduce vacío",
        description: "El número de conduce es un campo requerido.",
        variant: "destructive"
      });
      return;
    }

    const bultosNum = Number(cantidadBultos);
    if (isNaN(bultosNum) || bultosNum < 1) {
      toast({
        title: "Cantidad inválida",
        description: "La cantidad de bultos debe ser mayor o igual a 1.",
        variant: "destructive"
      });
      return;
    }

    // Check for duplicate Conduce Numbers in current session
    if (conducesCreados.some(c => c.numeroConduce === numeroConduce.trim())) {
      toast({
        title: "Conduce duplicado",
        description: "Ya ha agregado un conduce con este número en el lote actual.",
        variant: "destructive"
      });
      return;
    }

    // Auto-save the written address to the database if it changed
    if (cleanedAddress !== currentTextAddress) {
      const clientId = selectedClient.id;
      supabase
        .from('clientes')
        .update({ 
          direccion: cleanedAddress,
          updated_at: new Date().toISOString() 
        })
        .eq('id', clientId)
        .then(({ error }) => {
          if (error) {
            console.error('Error auto-updating client address:', error);
          } else {
            console.log(`Address auto-updated successfully for client ${clientId} to: ${cleanedAddress}`);
            setClientes(prev => prev.map(c => c.id === clientId ? { ...c, direccion: cleanedAddress } : c));
          }
        });
    }

    const newConduce: Conduce = {
      id: Math.random().toString(36).substr(2, 9), // temporary client-side ID
      numeroConduce: numeroConduce.trim(),
      numeroFactura: (numeroFactura.trim() || numeroConduce.trim()),
      numeroCliente: selectedClient.numeroCliente,
      razonSocial: selectedClient.razonSocial,
      ciudad: selectedClient.ciudad,
      ubicacion: cleanedAddress,
      cantidadBultos: bultosNum,
      laboratorio: selectedLab,
      region: selectedClient.zona === 'Sur' ? 'Sur' : selectedClient.zona === 'Este' ? 'Este' : 'Norte',
      estado: 'Pendiente',
      fechaCarga: fechaCarga,
      fechaEntrega: fechaCarga, // Placeholder delivery date, equal to load date
      ruta: selectedClient.ruta || '0',
    };

    setConducesCreados(prev => [newConduce, ...prev]);

    if (activePendingIdInForm) {
      setPendingPhotoItems(prev => prev.filter(p => p.id !== activePendingIdInForm));
      setActivePendingIdInForm(null);
    }
    
    // Reset specific form fields
    setNumeroConduce('');
    setNumeroFactura('');
    setCantidadBultos('1');
    setSelectedClient(null);
    setSearchQuery('');
    
    toast({
      title: "Conduce agregado",
      description: "Se agregó el conduce al lote actual con éxito.",
    });
  };

  // Handle removing a conduce from the list
  const handleRemoveConduce = (id: string) => {
    setConducesCreados(prev => prev.filter(c => c.id !== id));
  };

  // Handle saving the written address to the database during edit
  const handleSaveEditAddress = async () => {
    if (!editSelectedClient) return;
    
    setIsSavingEditAddress(true);
    try {
      console.log(`Saving address for client ${editSelectedClient.numeroCliente}:`, editDireccionEscrita);
      const newAddress = editDireccionEscrita.trim();
      
      const { error } = await supabase
        .from('clientes')
        .update({ 
          direccion: newAddress,
          updated_at: new Date().toISOString() 
        })
        .eq('id', editSelectedClient.id);
        
      if (error) throw error;
      
      // Update local client states
      setEditSelectedClient(prev => prev ? { ...prev, direccion: newAddress } : null);
      setClientes(prev => prev.map(c => c.id === editSelectedClient.id ? { ...c, direccion: newAddress } : c));
      
      toast({
        title: "Dirección guardada",
        description: "La dirección del cliente ha sido actualizada en la base de datos.",
      });
    } catch (e) {
      console.error('Error updating client address:', e);
      toast({
        title: "Error al guardar dirección",
        description: (e as Error).message || "No se pudo actualizar la dirección.",
        variant: "destructive"
      });
    } finally {
      setIsSavingEditAddress(false);
    }
  };

  // Helper to format date string to YYYY-MM-DD for date input
  const formatForDateInput = (val?: string): string => {
    if (!val) return new Date().toISOString().split('T')[0];
    if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return val;
    if (val.includes('/')) {
      const parts = val.split('/');
      if (parts.length === 3) {
        if (parts[2].length === 4) {
          return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
        }
        if (parts[0].length === 4) {
          return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
        }
      }
    }
    const d = new Date(val);
    if (!isNaN(d.getTime())) {
      return d.toISOString().split('T')[0];
    }
    return new Date().toISOString().split('T')[0];
  };

  // Handle start editing a staged conduce
  const handleEditClick = (conduce: Conduce) => {
    setEditingConduce(conduce);
    setEditNumeroConduce(conduce.numeroConduce);
    setEditNumeroFactura(conduce.numeroFactura);
    setEditCantidadBultos(String(conduce.cantidadBultos));
    setEditSelectedLab(conduce.laboratorio || selectedLab || 'Fersuaz');
    setEditFechaCarga(formatForDateInput(conduce.fechaCarga || conduce.fechaEntrega || fechaCarga));
    
    // Find the client object from the database list of clients
    const client = clientes.find(c => c.numeroCliente === conduce.numeroCliente);
    if (client) {
      setEditSelectedClient(client);
      setEditSearchQuery(client.razonSocial);
      setEditDireccionEscrita(conduce.ubicacion || client.direccion || (!isCoordinate(client.ubicacion || '') ? client.ubicacion : '') || '');
    } else {
      // Fallback
      const tempClient: Cliente = {
        id: '',
        numeroCliente: conduce.numeroCliente,
        razonSocial: conduce.razonSocial || '',
        ciudad: conduce.ciudad || '',
        direccion: conduce.ubicacion || '',
        ubicacion: '',
        zona: conduce.region === 'Sur' ? 'Sur' : 'Norte'
      };
      setEditSelectedClient(tempClient);
      setEditSearchQuery(conduce.razonSocial || '');
      setEditDireccionEscrita(conduce.ubicacion || '');
    }
    
    setIsEditConduceOpen(true);
  };

  // Handle saving the edits made to a conduce
  const handleSaveEdits = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingConduce) return;

    if (!editSelectedClient) {
      toast({
        title: "Cliente no seleccionado",
        description: "Debe buscar y seleccionar un cliente.",
        variant: "destructive"
      });
      return;
    }

    const cleanedAddress = editDireccionEscrita.trim();
    if (!cleanedAddress) {
      toast({
        title: "Dirección requerida",
        description: "Por favor escriba la dirección física del cliente.",
        variant: "destructive"
      });
      return;
    }

    if (!editNumeroConduce.trim()) {
      toast({
        title: "Número de Conduce vacío",
        description: "El número de conduce es requerido.",
        variant: "destructive"
      });
      return;
    }

    const bultosNum = Number(editCantidadBultos);
    if (isNaN(bultosNum) || bultosNum < 1) {
      toast({
        title: "Cantidad de bultos inválida",
        description: "La cantidad debe ser mayor o igual a 1.",
        variant: "destructive"
      });
      return;
    }

    // Check duplicate Conduce Numbers in current session (excluding the current one)
    if (conducesCreados.some(c => c.id !== editingConduce.id && c.numeroConduce === editNumeroConduce.trim())) {
      toast({
        title: "Conduce duplicado",
        description: "Ya existe otro conduce con este número en el lote actual.",
        variant: "destructive"
      });
      return;
    }

    // Auto-save the written address to the database if it changed
    const currentAddress = editSelectedClient.direccion || (!isCoordinate(editSelectedClient.ubicacion || '') ? editSelectedClient.ubicacion : '') || '';
    if (cleanedAddress !== currentAddress && editSelectedClient.id) {
      const clientId = editSelectedClient.id;
      supabase
        .from('clientes')
        .update({ 
          direccion: cleanedAddress,
          updated_at: new Date().toISOString() 
        })
        .eq('id', clientId)
        .then(({ error }) => {
          if (error) {
            console.error('Error auto-updating client address during edit:', error);
          } else {
            setClientes(prev => prev.map(c => c.id === clientId ? { ...c, direccion: cleanedAddress } : c));
          }
        });
    }

    // Update the conduce in the list
    setConducesCreados(prev => prev.map(c => c.id === editingConduce.id ? {
      ...c,
      numeroConduce: editNumeroConduce.trim(),
      numeroFactura: (editNumeroFactura.trim() || editNumeroConduce.trim()),
      numeroCliente: editSelectedClient.numeroCliente,
      razonSocial: editSelectedClient.razonSocial,
      ciudad: editSelectedClient.ciudad,
      ubicacion: cleanedAddress,
      cantidadBultos: bultosNum,
      laboratorio: editSelectedLab || c.laboratorio,
      fechaCarga: editFechaCarga || c.fechaCarga || fechaCarga,
      fechaEntrega: editFechaCarga || c.fechaEntrega || fechaCarga,
      region: editSelectedClient.zona === 'Sur' ? 'Sur' : (editSelectedClient.zona === 'Este' ? 'Este' : 'Norte'),
      ruta: editSelectedClient.ruta || c.ruta || '0',
    } : c));

    setIsEditConduceOpen(false);
    setEditingConduce(null);

    toast({
      title: "Conduce actualizado",
      description: "El conduce ha sido actualizado con éxito.",
    });
  };

  // Action: Close Load batch and upload to Database as 'Pendiente'
  const handleCloseLoad = async () => {
    if (conducesCreados.length === 0) {
      toast({
        title: "Lote vacío",
        description: "Agregue al menos un conduce antes de cerrar la carga.",
        variant: "destructive"
      });
      return;
    }

    setIsSubmitting(true);
    try {
      console.log('Inserting batch of pending conduces:', conducesCreados);
      
      // Map all conduces to DB format
      const dbRows = conducesCreados.map(conduce => {
        const mapped = mapConduceToDbConduce(conduce);
        // Delete temporary client-side ID so database generates a proper UUID
        delete mapped.id;
        // Ensure non-existent columns like ruta are never sent to conduces table
        delete (mapped as any).ruta;
        // Strip any undefined keys
        Object.keys(mapped).forEach(key => (mapped as any)[key] === undefined && delete (mapped as any)[key]);
        return mapped;
      });

      const { error } = await supabase
        .from('conduces')
        .insert(dbRows);

      if (error) throw error;

      clearProgressiveCache();

      toast({
        title: "Carga enviada",
        description: `Se han registrado ${conducesCreados.length} conduces pendientes de aprobación por el administrador.`,
      });

      // Clear batch list
      setConducesCreados([]);
      
      // Redirect back to laboratory or dashboard
      const destLab = lockedLab || user?.laboratorio;
      if (destLab === 'Fersuaz') navigate('/fersuaz');
      else if (destLab === 'Taapharmaceutica') navigate('/taapharmaceutica');
      else if (destLab === 'Innovacion Quimica') navigate('/innovacion-quimica');
      else if (destLab === 'Krishpar Care Dominicana' || destLab === 'Krishpar care dominicana') navigate('/krishpar');
      else navigate('/control-bultos');
      
    } catch (error) {
      console.error('Error saving pending conduces:', error);
      toast({
        title: "Error al guardar la carga",
        description: (error as Error).message || "Ocurrió un error inesperado al subir la información.",
        variant: "destructive"
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Back navigation destination
  const handleGoBack = () => {
    const destLab = lockedLab || user?.laboratorio;
    if (destLab === 'Fersuaz') navigate('/fersuaz');
    else if (destLab === 'Taapharmaceutica') navigate('/taapharmaceutica');
    else if (destLab === 'Innovacion Quimica') navigate('/innovacion-quimica');
    else if (destLab === 'Krishpar Care Dominicana' || destLab === 'Krishpar care dominicana') navigate('/krishpar');
    else if (destLab === 'LAM') navigate('/lam');
    else navigate('/control-bultos');
  };

  return (
    <Layout>
      <div className="space-y-6 animate-fade-in pb-10">
        
        {/* Header Actions */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="outline" size="icon" onClick={handleGoBack}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Crear Archivo de Conduces</h1>
              <p className="text-sm text-muted-foreground">
                {lockedLab
                  ? `Crea conduces manualmente, subiendo fotos o importando un archivo Excel/CSV para el lote de carga de ${lockedLab}.`
                  : 'Crea conduces manualmente, subiendo fotos o importando un archivo Excel/CSV para el lote de carga del laboratorio.'}
              </p>
            </div>
          </div>
          
          <Badge className="bg-royal-blue text-white px-3 py-1 font-bold">
            {lockedLab ? `Lab: ${lockedLab}` : user?.laboratorio ? `Lab: ${user.laboratorio}` : 'Rol: Administrador'}
          </Badge>
        </div>

        {/* Content grid */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          
          {/* Column 1: Photo Upload + Manual Form (1/3 width) */}
          <div className="xl:col-span-1 space-y-6">
            <AutoPhotoConduceUploader
              clientes={clientes}
              loadingClientes={loadingClientes}
              selectedLab={selectedLab}
              lockedLab={lockedLab}
              laboratorios={LABORATORIOS}
              isAdmin={isAdmin}
              onLabChange={handleLabChange}
              defaultFechaCarga={fechaCarga}
              existingConduceNumbers={existingConduceNumbers}
              onAutoAddConduce={handleAutoAddConduce}
              onPrefillManualForm={handlePrefillManualForm}
              onRequestCreateClient={handleRequestCreateClientFromPhoto}
              pendingItems={pendingPhotoItems}
              setPendingItems={setPendingPhotoItems}
            />

            <Card className="border-border/40 shadow-md">
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-sm font-semibold text-royal-blue dark:text-white uppercase tracking-wider">
                  Cargar conduces
                </CardTitle>
                <CardDescription className="text-xs">
                  Completa los datos del conduce de entrega.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-5">
                <form onSubmit={handleAddConduce} className="space-y-4">
                  
                  {/* Lab Selector */}
                  <div className="space-y-1.5">
                    <Label htmlFor="lab-select" className="text-xs font-semibold">Laboratorio Destinatario</Label>
                    <Select value={selectedLab} onValueChange={handleLabChange} disabled={!isAdmin}>
                      <SelectTrigger id="lab-select" className={!isAdmin ? "opacity-80 cursor-not-allowed bg-muted" : ""}>
                        <SelectValue placeholder="Seleccione laboratorio" />
                      </SelectTrigger>
                      <SelectContent>
                        {LABORATORIOS.map(lab => (
                          <SelectItem key={lab} value={lab}>{lab}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {!isAdmin && (
                      <p className="text-[10px] text-muted-foreground italic">
                        * Solo el usuario administrador puede cambiar el laboratorio.
                      </p>
                    )}
                  </div>

                  {/* Client Search */}
                  <div className="space-y-1.5 relative" ref={dropdownRef}>
                    <div className="flex justify-between items-center">
                      <Label htmlFor="client-search" className="text-xs font-semibold">Buscar Cliente (Nombre o Código)</Label>
                      <button 
                        type="button" 
                        onClick={() => {
                          const nextNum = getNextClientNumber();
                          setNewClientCode(nextNum);
                          setNewClientSocial(searchQuery);
                          setNewClientCity('');
                          setNewClientAddress('');
                          setNewClientPhone('');
                          setNewClientZone('Norte');
                          setActivePendingForClientCreate(null);
                          setIsCreateClientOpen(true);
                        }}
                        className="text-xs text-royal-blue hover:text-royal-blue/80 font-bold flex items-center gap-0.5 bg-transparent border-none cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Nuevo
                      </button>
                    </div>
                    <Input 
                      id="client-search" 
                      placeholder={loadingClientes ? "Cargando clientes..." : "Escriba nombre del cliente..."}
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setShowDropdown(true);
                        if (selectedClient) {
                          setSelectedClient(null);
                        }
                      }}
                      disabled={loadingClientes}
                      autoComplete="off"
                    />
                    
                    {showDropdown && filteredClientes.length > 0 && (
                      <div className="absolute z-50 w-full mt-1 bg-popover text-popover-foreground border rounded-md shadow-lg max-h-[220px] overflow-y-auto divide-y">
                        {filteredClientes.map(client => (
                          <div
                            key={client.id}
                            className="p-2.5 text-xs hover:bg-muted cursor-pointer transition-colors"
                            onClick={() => {
                              setSelectedClient(client);
                              setSearchQuery(client.razonSocial);
                              setShowDropdown(false);
                            }}
                          >
                            <p className="font-bold">{client.razonSocial}</p>
                            <div className="flex justify-between text-[10px] text-muted-foreground mt-0.5">
                              <span>RNC: {client.rnc || client.numeroCliente || 'No registrado'}</span>
                              <span>Ciudad: {client.ciudad}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {showDropdown && searchQuery.trim() && filteredClientes.length === 0 && (
                      <div className="absolute z-50 w-full mt-1 bg-popover text-popover-foreground border rounded-md shadow-lg p-3 text-center text-xs">
                        <p className="text-muted-foreground mb-2">No se encontró el cliente "{searchQuery}"</p>
                        <Button
                          type="button"
                          size="sm"
                          className="bg-royal-blue text-white w-full text-xs font-bold"
                          onClick={() => {
                            const nextNum = getNextClientNumber();
                            setNewClientCode(nextNum);
                            setNewClientSocial(searchQuery);
                            setNewClientCity('');
                            setNewClientAddress('');
                            setNewClientPhone('');
                            setNewClientZone('Norte');
                            setActivePendingForClientCreate(null);
                            setIsCreateClientOpen(true);
                            setShowDropdown(false);
                          }}
                        >
                          <Plus className="h-3 w-3 mr-1" />
                          Crear nuevo cliente
                        </Button>
                      </div>
                    )}
                  </div>

                  {/* Client Metadata Displays */}
                  {selectedClient && (
                    <div className="p-3 bg-muted/50 rounded-lg border border-border/80 text-xs space-y-1.5 animate-scale-in">
                      <div className="flex justify-between">
                        <span className="font-semibold text-muted-foreground">RNC:</span>
                        <span className="font-bold">{selectedClient.rnc || selectedClient.numeroCliente || 'No registrado'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-semibold text-muted-foreground">Ciudad:</span>
                        <span className="font-bold text-royal-blue dark:text-royal-yellow">{selectedClient.ciudad}</span>
                      </div>
                      <div className="flex flex-col pt-0.5">
                        <span className="font-semibold text-muted-foreground mb-1">Dirección:</span>
                        <div className="flex gap-1.5 items-center">
                          <Input 
                            id="client-address"
                            className="text-xs h-8 bg-background border-border/80 grow"
                            placeholder="Escriba la dirección escrita del cliente..."
                            value={direccionEscrita}
                            onChange={(e) => setDireccionEscrita(e.target.value)}
                          />
                          {direccionEscrita !== currentTextAddress && (
                            <Button 
                              type="button" 
                              size="sm" 
                              onClick={handleSaveAddress}
                              disabled={isSavingAddress}
                              className="h-8 text-[10px] px-2.5 bg-green-600 hover:bg-green-700 text-white font-semibold transition-colors shrink-0"
                            >
                              {isSavingAddress ? '...' : 'Guardar'}
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Conduce Details */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="num-conduce" className="text-xs font-semibold">No. Conduce</Label>
                      <Input 
                        id="num-conduce" 
                        placeholder="Ej: 80894700" 
                        value={numeroConduce}
                        onChange={(e) => setNumeroConduce(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="num-factura" className="text-xs font-semibold">No. Factura <span className="text-[10px] text-muted-foreground">(Opcional)</span></Label>
                      <Input 
                        id="num-factura" 
                        placeholder="Ej: 1002345" 
                        value={numeroFactura}
                        onChange={(e) => setNumeroFactura(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Quantity and Date */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="cant-bultos" className="text-xs font-semibold">Cantidad de Bultos</Label>
                      <Input 
                        id="cant-bultos" 
                        type="number"
                        min="1"
                        value={cantidadBultos}
                        onChange={(e) => setCantidadBultos(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="fecha-carga" className="text-xs font-semibold">Fecha de Carga</Label>
                      <Input 
                        id="fecha-carga" 
                        type="date"
                        value={fechaCarga}
                        onChange={(e) => setFechaCarga(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Add Button */}
                  <Button type="submit" className="w-full bg-royal-blue hover:bg-royal-blue/90 font-semibold flex items-center justify-center gap-1.5 mt-2">
                    <Plus className="h-4 w-4" />
                    Agregar Conduce
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>

          {/* Column 2 & 3: List & Operations (2/3 width) */}
          <div className="xl:col-span-2 space-y-6">
            
            {/* Totals Indicators */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <Card className="border-border/40 shadow-sm">
                <CardContent className="p-4 flex flex-col justify-center">
                  <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Total Conduces</span>
                  <span className="text-2xl font-extrabold text-royal-blue mt-1">{conducesCreados.length}</span>
                </CardContent>
              </Card>
              <Card className="border-border/40 shadow-sm">
                <CardContent className="p-4 flex flex-col justify-center">
                  <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Bultos Totales</span>
                  <span className="text-2xl font-extrabold text-green-600 mt-1">{totalBultosCount}</span>
                </CardContent>
              </Card>
              
              <div className="col-span-2 flex items-center justify-end gap-2.5">
                <Button
                  variant="outline"
                  onClick={() => printConducesA4(conducesCreados)}
                  disabled={conducesCreados.length === 0}
                  className="flex items-center gap-1.5"
                >
                  <Printer className="h-4 w-4" />
                  <span>Imprimir A4</span>
                </Button>
                <Button
                  variant="outline"
                  onClick={() => printConduceLabels(conducesCreados)}
                  disabled={conducesCreados.length === 0}
                  className="flex items-center gap-1.5"
                >
                  <FileText className="h-4 w-4" />
                  <span>Imprimir Etiquetas</span>
                </Button>
                <Button
                  onClick={handleCloseLoad}
                  disabled={conducesCreados.length === 0 || isSubmitting}
                  className="bg-green-600 hover:bg-green-700 text-white font-bold flex items-center gap-1.5 min-w-[120px]"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Guardando...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Cerrar Carga</span>
                    </>
                  )}
                </Button>
              </div>
            </div>

            {/* List Table Card */}
            <Card className="border-border/40 shadow-md">
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-sm font-semibold text-royal-blue dark:text-white uppercase tracking-wider">
                  Listado de Conduces Creados
                </CardTitle>
                <CardDescription className="text-xs">
                  Conduces acumulados en el lote de carga actual.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto pb-2">
                  <Table className="min-w-[700px]">
                    <TableHeader className="bg-muted/50">
                      <TableRow>
                        <TableHead className="w-4 hover:bg-transparent"></TableHead>
                        <TableHead className="font-bold">No. Conduce</TableHead>
                        <TableHead className="font-bold">No. Factura</TableHead>
                        <TableHead className="font-bold">Cliente</TableHead>
                        <TableHead className="font-bold">Ciudad</TableHead>
                        <TableHead className="font-bold text-right">Bultos</TableHead>
                        <TableHead className="w-10 hover:bg-transparent"></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {conducesCreados.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={7} className="h-48 text-center text-muted-foreground text-xs">
                            <div className="flex flex-col items-center justify-center gap-2">
                              <FileText className="h-8 w-8 text-muted-foreground/45" />
                              <p className="font-semibold">No se han creado conduces aún</p>
                              <p className="text-[11px] text-muted-foreground/80">Completa el formulario de la izquierda para agregar conduces.</p>
                            </div>
                          </TableCell>
                        </TableRow>
                      ) : (
                        conducesCreados.map((item, index) => (
                          <TableRow key={item.id} className="hover:bg-muted/20">
                            <TableCell className="text-muted-foreground font-semibold text-[10px] text-center">
                              {conducesCreados.length - index}
                            </TableCell>
                            <TableCell className="font-bold">
                              <div>
                                <span>{item.numeroConduce}</span>
                                {item.laboratorio && (
                                  <span className="block text-[10px] font-medium text-royal-blue/80 dark:text-blue-300">
                                    {item.laboratorio}
                                  </span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="font-semibold text-muted-foreground">
                              <div>
                                <span>{item.numeroFactura}</span>
                                {item.fechaCarga && (
                                  <span className="block text-[10px] text-muted-foreground/80 font-normal">
                                    📅 {item.fechaCarga}
                                  </span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell>
                              <div>
                                <p className="font-bold text-xs">{item.razonSocial}</p>
                                <span className="text-[9px] text-muted-foreground">Cód: {item.numeroCliente}</span>
                              </div>
                            </TableCell>
                            <TableCell className="font-semibold text-royal-blue dark:text-royal-yellow">{item.ciudad}</TableCell>
                            <TableCell className="font-bold text-right text-green-600">{item.cantidadBultos}</TableCell>
                            <TableCell>
                              <div className="flex gap-1 justify-end">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => printConducesA4([item])}
                                  className="text-slate-600 hover:text-royal-blue hover:bg-royal-blue/10 h-8 w-8"
                                  title="Imprimir A4"
                                >
                                  <Printer className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => printConduceLabels([item])}
                                  className="text-slate-600 hover:text-royal-blue hover:bg-royal-blue/10 h-8 w-8"
                                  title="Imprimir Etiquetas"
                                >
                                  <FileText className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => handleEditClick(item)}
                                  className="text-slate-600 hover:text-royal-blue hover:bg-royal-blue/10 h-8 w-8"
                                  title="Editar conduce"
                                >
                                  <Pencil className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => handleRemoveConduce(item.id)}
                                  className="text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 h-8 w-8"
                                  title="Eliminar conduce"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
        {/* Create Client Dialog */}
        <Dialog
          open={isCreateClientOpen}
          onOpenChange={(open) => {
            setIsCreateClientOpen(open);
            if (!open) setActivePendingForClientCreate(null);
          }}
        >
          <DialogContent className="max-w-md rounded-xl p-5 border border-border/40 shadow-lg bg-card">
            <DialogHeader className="pb-3 border-b">
              <DialogTitle className="text-base font-bold text-royal-blue dark:text-white">
                Crear Nuevo Cliente
              </DialogTitle>
              <DialogDescription className="text-xs">
                Registra un nuevo cliente en el sistema para poder crearle conduces.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreateClient} className="space-y-4 pt-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="new-client-code" className="text-xs font-semibold">Número de Cliente</Label>
                  <Input 
                    id="new-client-code" 
                    placeholder="Ej: 20500" 
                    value={newClientCode}
                    onChange={(e) => setNewClientCode(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="new-client-zone" className="text-xs font-semibold">Zona</Label>
                  <Select 
                    value={newClientZone} 
                    onValueChange={(value) => setNewClientZone(value as 'Norte' | 'Sur' | 'Este')}
                  >
                    <SelectTrigger id="new-client-zone">
                      <SelectValue placeholder="Seleccione zona" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Norte">Norte</SelectItem>
                      <SelectItem value="Sur">Sur</SelectItem>
                      <SelectItem value="Este">Este</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-client-social" className="text-xs font-semibold">Nombre / Razón Social</Label>
                <Input 
                  id="new-client-social" 
                  placeholder="Ej: Farmacia Santa Fe" 
                  value={newClientSocial}
                  onChange={(e) => setNewClientSocial(e.target.value)}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="new-client-city" className="text-xs font-semibold">Ciudad / Provincia</Label>
                  <Input 
                    id="new-client-city" 
                    placeholder="Ej: LA VEGA" 
                    value={newClientCity}
                    onChange={(e) => setNewClientCity(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="new-client-phone" className="text-xs font-semibold">Teléfono <span className="text-[10px] text-muted-foreground">(Opcional)</span></Label>
                  <Input 
                    id="new-client-phone" 
                    placeholder="Ej: 809-555-1234" 
                    value={newClientPhone}
                    onChange={(e) => setNewClientPhone(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-client-address" className="text-xs font-semibold">Dirección Física (Calle, Sector, Ciudad)</Label>
                <Input 
                  id="new-client-address" 
                  placeholder="Ej: Calle Federico Basilis, Bayacanes, La Vega" 
                  value={newClientAddress}
                  onChange={(e) => setNewClientAddress(e.target.value)}
                  required
                />
              </div>

              <div className="flex gap-2 justify-end pt-3 border-t">
                <Button 
                  type="button" 
                  variant="outline" 
                  size="sm"
                  onClick={() => setIsCreateClientOpen(false)}
                  disabled={isCreatingClient}
                >
                  Cancelar
                </Button>
                <Button 
                  type="submit" 
                  size="sm"
                  className="bg-royal-blue hover:bg-royal-blue/90 font-bold"
                  disabled={isCreatingClient}
                >
                  {isCreatingClient ? 'Guardando...' : 'Guardar Cliente'}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>

        {/* Edit Conduce Dialog */}
        <Dialog open={isEditConduceOpen} onOpenChange={setIsEditConduceOpen}>
          <DialogContent className="max-w-md rounded-xl p-5 border border-border/40 shadow-lg bg-card">
            <DialogHeader className="pb-3 border-b">
              <DialogTitle className="text-base font-bold text-royal-blue dark:text-white">
                Editar Conduce
              </DialogTitle>
              <DialogDescription className="text-xs">
                Modifica los datos del conduce seleccionado.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSaveEdits} className="space-y-4 pt-4">
              
              {/* Client Search */}
              <div className="space-y-1.5 relative">
                <Label className="text-xs font-semibold">Buscar Cliente (Nombre o Código)</Label>
                <Input 
                  placeholder="Escriba nombre del cliente..."
                  value={editSearchQuery}
                  onChange={(e) => {
                    setEditSearchQuery(e.target.value);
                    setEditShowDropdown(true);
                    if (editSelectedClient) {
                      setEditSelectedClient(null);
                    }
                  }}
                  autoComplete="off"
                />
                
                {editShowDropdown && filteredEditClientes.length > 0 && (
                  <div className="absolute z-50 w-full mt-1 bg-popover text-popover-foreground border rounded-md shadow-lg max-h-[180px] overflow-y-auto divide-y">
                    {filteredEditClientes.map(client => (
                      <div
                        key={client.id}
                        className="p-2.5 text-xs hover:bg-muted cursor-pointer transition-colors"
                        onClick={() => {
                          setEditSelectedClient(client);
                          setEditSearchQuery(client.razonSocial);
                          setEditShowDropdown(false);
                          setEditDireccionEscrita(client.ubicacion || '');
                        }}
                      >
                        <p className="font-bold">{client.razonSocial}</p>
                        <div className="flex justify-between text-[10px] text-muted-foreground mt-0.5">
                          <span>RNC: {client.rnc || client.numeroCliente || 'No registrado'}</span>
                          <span>Ciudad: {client.ciudad}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Client Metadata Displays */}
              {editSelectedClient && (
                <div className="p-3 bg-muted/50 rounded-lg border border-border/80 text-xs space-y-1.5 animate-scale-in">
                  <div className="flex justify-between">
                    <span className="font-semibold text-muted-foreground">RNC/Código:</span>
                    <span className="font-bold">{editSelectedClient.rnc || editSelectedClient.numeroCliente || 'No registrado'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-semibold text-muted-foreground">Ciudad:</span>
                    <span className="font-bold text-royal-blue dark:text-royal-yellow">{editSelectedClient.ciudad}</span>
                  </div>
                  <div className="flex flex-col pt-0.5">
                    <span className="font-semibold text-muted-foreground mb-1">Dirección:</span>
                    <div className="flex gap-1.5 items-center">
                      <Input 
                        className="text-xs h-8 bg-background border-border/80 grow"
                        placeholder="Escriba la dirección escrita del cliente..."
                        value={editDireccionEscrita}
                        onChange={(e) => setEditDireccionEscrita(e.target.value)}
                      />
                      {editDireccionEscrita !== (editSelectedClient.ubicacion || '') && editSelectedClient.id && (
                        <Button 
                          type="button" 
                          size="sm" 
                          onClick={handleSaveEditAddress}
                          disabled={isSavingEditAddress}
                          className="h-8 text-[10px] px-2.5 bg-green-600 hover:bg-green-700 text-white font-semibold transition-colors shrink-0"
                        >
                          {isSavingEditAddress ? '...' : 'Guardar'}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Conduce Details */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-num-conduce" className="text-xs font-semibold">No. Conduce</Label>
                  <Input 
                    id="edit-num-conduce" 
                    placeholder="Ej: 80894700" 
                    value={editNumeroConduce}
                    onChange={(e) => setEditNumeroConduce(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-num-factura" className="text-xs font-semibold">No. Factura</Label>
                  <Input 
                    id="edit-num-factura" 
                    placeholder="Ej: 1002345" 
                    value={editNumeroFactura}
                    onChange={(e) => setEditNumeroFactura(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-cant-bultos" className="text-xs font-semibold">Cantidad de Bultos</Label>
                  <Input 
                    id="edit-cant-bultos" 
                    type="number" 
                    min="1" 
                    value={editCantidadBultos}
                    onChange={(e) => setEditCantidadBultos(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-fecha-carga" className="text-xs font-semibold">Fecha</Label>
                  <Input 
                    id="edit-fecha-carga" 
                    type="date" 
                    value={editFechaCarga}
                    onChange={(e) => setEditFechaCarga(e.target.value)}
                    required
                  />
                </div>
              </div>

              {/* Edit Laboratory */}
              <div className="space-y-1.5">
                <Label htmlFor="edit-lab" className="text-xs font-semibold">Laboratorio Destinatario</Label>
                <Select value={editSelectedLab} onValueChange={setEditSelectedLab} disabled={!isAdmin}>
                  <SelectTrigger id="edit-lab" className={!isAdmin ? "opacity-80 cursor-not-allowed bg-muted" : ""}>
                    <SelectValue placeholder="Seleccione laboratorio" />
                  </SelectTrigger>
                  <SelectContent>
                    {LABORATORIOS.map(lab => (
                      <SelectItem key={lab} value={lab}>{lab}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!isAdmin && (
                  <p className="text-[10px] text-muted-foreground italic">
                    * Solo el usuario administrador puede cambiar el laboratorio.
                  </p>
                )}
              </div>

              <div className="flex gap-2 justify-end pt-3 border-t">
                <Button 
                  type="button" 
                  variant="outline" 
                  size="sm"
                  onClick={() => {
                    setIsEditConduceOpen(false);
                    setEditingConduce(null);
                  }}
                >
                  Cancelar
                </Button>
                <Button 
                  type="submit" 
                  size="sm"
                  className="bg-royal-blue hover:bg-royal-blue/90 font-bold"
                >
                  Guardar Cambios
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>

      </div>
    </Layout>
  );
};

export default CrearConduces;
