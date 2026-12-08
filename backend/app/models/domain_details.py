from sqlalchemy import CheckConstraint
from app.extensions import db
from app.utils.time import to_iso_utc


class EventDetail(db.Model):
    __tablename__ = "event_details"

    resource_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resources.id", ondelete="CASCADE"),
        primary_key=True,
    )
    event_type = db.Column(db.String(40), nullable=False, default="conference", server_default="conference")
    ticket_category = db.Column(db.String(60), nullable=False, default="General", server_default="General")
    event_date = db.Column(db.DateTime(timezone=True), nullable=False)

    resource = db.relationship("Resource", back_populates="event_detail")

    def to_dict(self) -> dict:
        return {
            "event_type": self.event_type,
            "ticket_category": self.ticket_category,
            "event_date": to_iso_utc(self.event_date),
        }


class ComputeResourceDetail(db.Model):
    __tablename__ = "compute_resource_details"

    resource_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resources.id", ondelete="CASCADE"),
        primary_key=True,
    )
    gpu_model = db.Column(db.String(100), nullable=False)
    total_gpu_count = db.Column(db.Integer, nullable=False)
    remaining_gpu_count = db.Column(db.Integer, nullable=False)
    vram_per_gpu_gb = db.Column(db.Integer, nullable=False)
    total_vram_gb = db.Column(db.Integer, nullable=False)
    remaining_vram_gb = db.Column(db.Integer, nullable=False)
    total_cpu_cores = db.Column(db.Integer, nullable=False)
    remaining_cpu_cores = db.Column(db.Integer, nullable=False)
    total_ram_gb = db.Column(db.Integer, nullable=False)
    remaining_ram_gb = db.Column(db.Integer, nullable=False)
    total_storage_gb = db.Column(db.Integer, nullable=False)
    remaining_storage_gb = db.Column(db.Integer, nullable=False)
    max_compute_duration_hours = db.Column(db.Integer, nullable=False, default=24, server_default="24")
    allowed_priorities = db.Column(
        db.String(120), nullable=False, default="low,normal,high,urgent", server_default="low,normal,high,urgent"
    )

    resource = db.relationship("Resource", back_populates="compute_detail")

    __table_args__ = (
        CheckConstraint("total_gpu_count > 0", name="ck_compute_total_gpu_pos"),
        CheckConstraint("remaining_gpu_count >= 0 AND remaining_gpu_count <= total_gpu_count", name="ck_compute_rem_gpu"),
        CheckConstraint("total_vram_gb > 0", name="ck_compute_total_vram_pos"),
        CheckConstraint("remaining_vram_gb >= 0 AND remaining_vram_gb <= total_vram_gb", name="ck_compute_rem_vram"),
        CheckConstraint("total_cpu_cores > 0", name="ck_compute_total_cpu_pos"),
        CheckConstraint("remaining_cpu_cores >= 0 AND remaining_cpu_cores <= total_cpu_cores", name="ck_compute_rem_cpu"),
        CheckConstraint("total_ram_gb > 0", name="ck_compute_total_ram_pos"),
        CheckConstraint("remaining_ram_gb >= 0 AND remaining_ram_gb <= total_ram_gb", name="ck_compute_rem_ram"),
        CheckConstraint("total_storage_gb > 0", name="ck_compute_total_storage_pos"),
        CheckConstraint(
            "remaining_storage_gb >= 0 AND remaining_storage_gb <= total_storage_gb",
            name="ck_compute_rem_storage",
        ),
        CheckConstraint("max_compute_duration_hours > 0", name="ck_compute_max_hours_pos"),
    )

    def to_dict(self) -> dict:
        return {
            "gpu_model": self.gpu_model,
            "total_gpu_count": self.total_gpu_count,
            "remaining_gpu_count": self.remaining_gpu_count,
            "vram_per_gpu_gb": self.vram_per_gpu_gb,
            "total_vram_gb": self.total_vram_gb,
            "remaining_vram_gb": self.remaining_vram_gb,
            "total_cpu_cores": self.total_cpu_cores,
            "remaining_cpu_cores": self.remaining_cpu_cores,
            "total_ram_gb": self.total_ram_gb,
            "remaining_ram_gb": self.remaining_ram_gb,
            "total_storage_gb": self.total_storage_gb,
            "remaining_storage_gb": self.remaining_storage_gb,
            "max_compute_duration_hours": self.max_compute_duration_hours,
            "allowed_priorities": [p.strip() for p in self.allowed_priorities.split(",") if p.strip()],
        }


class EvChargingDetail(db.Model):
    __tablename__ = "ev_charging_details"

    resource_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resources.id", ondelete="CASCADE"),
        primary_key=True,
    )
    station_name = db.Column(db.String(160), nullable=False)
    connector_type = db.Column(db.String(40), nullable=False)
    power_capacity_kw = db.Column(db.Float, nullable=False)
    default_duration_minutes = db.Column(db.Integer, nullable=False, default=60, server_default="60")

    resource = db.relationship("Resource", back_populates="ev_detail")

    __table_args__ = (
        CheckConstraint("power_capacity_kw > 0", name="ck_ev_power_positive"),
        CheckConstraint("default_duration_minutes > 0", name="ck_ev_duration_positive"),
    )

    def to_dict(self) -> dict:
        return {
            "station_name": self.station_name,
            "connector_type": self.connector_type,
            "power_capacity_kw": self.power_capacity_kw,
            "default_duration_minutes": self.default_duration_minutes,
        }


class LabEquipmentDetail(db.Model):
    __tablename__ = "lab_equipment_details"

    resource_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resources.id", ondelete="CASCADE"),
        primary_key=True,
    )
    laboratory_name = db.Column(db.String(160), nullable=False)
    equipment_category = db.Column(db.String(80), nullable=False)
    supervisor_name = db.Column(db.String(120), nullable=False)
    max_usage_minutes = db.Column(db.Integer, nullable=False, default=180, server_default="180")

    resource = db.relationship("Resource", back_populates="lab_detail")

    __table_args__ = (CheckConstraint("max_usage_minutes > 0", name="ck_lab_max_usage_positive"),)

    def to_dict(self) -> dict:
        return {
            "laboratory_name": self.laboratory_name,
            "equipment_category": self.equipment_category,
            "supervisor_name": self.supervisor_name,
            "max_usage_minutes": self.max_usage_minutes,
        }


class ParkingFacilityDetail(db.Model):
    __tablename__ = "parking_facility_details"

    resource_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resources.id", ondelete="CASCADE"),
        primary_key=True,
    )
    facility_name = db.Column(db.String(160), nullable=False)
    parking_zone = db.Column(db.String(60), nullable=False)
    vehicle_type = db.Column(db.String(40), nullable=False, default="car", server_default="car")
    is_ev_compatible = db.Column(db.Boolean, nullable=False, default=False, server_default="false")

    resource = db.relationship("Resource", back_populates="parking_detail")

    def to_dict(self) -> dict:
        return {
            "facility_name": self.facility_name,
            "parking_zone": self.parking_zone,
            "vehicle_type": self.vehicle_type,
            "is_ev_compatible": self.is_ev_compatible,
        }


class WarehouseDockDetail(db.Model):
    __tablename__ = "warehouse_dock_details"

    resource_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resources.id", ondelete="CASCADE"),
        primary_key=True,
    )
    warehouse_name = db.Column(db.String(160), nullable=False)
    supported_cargo_types = db.Column(db.String(255), nullable=False)
    dock_capacity = db.Column(db.Integer, nullable=False)
    default_loading_minutes = db.Column(db.Integer, nullable=False, default=45, server_default="45")
    default_unloading_minutes = db.Column(db.Integer, nullable=False, default=45, server_default="45")

    resource = db.relationship("Resource", back_populates="warehouse_detail")

    __table_args__ = (
        CheckConstraint("dock_capacity > 0", name="ck_warehouse_dock_capacity_pos"),
        CheckConstraint("default_loading_minutes > 0", name="ck_warehouse_load_min_pos"),
        CheckConstraint("default_unloading_minutes > 0", name="ck_warehouse_unload_min_pos"),
    )

    def to_dict(self) -> dict:
        return {
            "warehouse_name": self.warehouse_name,
            "supported_cargo_types": [c.strip() for c in self.supported_cargo_types.split(",") if c.strip()],
            "dock_capacity": self.dock_capacity,
            "default_loading_minutes": self.default_loading_minutes,
            "default_unloading_minutes": self.default_unloading_minutes,
        }
