from flask import Blueprint, request
from app.middleware.auth import require_role
from app.models.user import User
from app.services.booking_service import cancel_booking, get_user_booking, list_user_bookings
from app.utils.responses import success_response
from app.utils.validators import parse_uuid

bookings_bp = Blueprint("bookings", __name__, url_prefix="/api/bookings")


@bookings_bp.get("/my")
@require_role("consumer", "user", "admin")
def my_bookings_route(current_user: User):
    status_filter = request.args.get("status")
    bookings = list_user_bookings(current_user, status_filter=status_filter)
    return success_response({"bookings": bookings}, message="Bookings fetched successfully")


@bookings_bp.get("/<string:booking_id>")
@require_role("consumer", "user", "admin")
def get_booking_route(booking_id: str, current_user: User):
    parsed_id = parse_uuid(booking_id, "booking ID")
    booking = get_user_booking(current_user, parsed_id)
    return success_response({"booking": booking}, message="Booking fetched successfully")


@bookings_bp.post("/<string:booking_id>/cancel")
@require_role("consumer", "user", "admin")
def cancel_booking_route(booking_id: str, current_user: User):
    parsed_id = parse_uuid(booking_id, "booking ID")
    booking = cancel_booking(current_user, parsed_id)
    return success_response({"booking": booking}, message="Booking cancelled and seats released")
